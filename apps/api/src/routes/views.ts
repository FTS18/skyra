import { Hono } from "hono";
import type { D1DatabaseLike } from "../lib/d1GalleryStore.ts";
import { deriveDomainSecret, sha256Hex } from "../lib/publishTicket.ts";
import { consumeRateBucket, getTrustedClientIp, type RateBucket } from "../lib/rateLimit.ts";

export interface ViewsRouterOptions {
  readonly db: D1DatabaseLike | null;
  readonly saltSecret?: string | undefined;
  readonly deriveFromMaster?: boolean | undefined;
  readonly edgeKey?: string | undefined;
}

const BOT_UA_RE =
  /bot|crawl|spider|slurp|mediapartners|facebookexternalhit|bingpreview|lighthouse|headlesschrome|curl\/|wget\/|python-requests/i;
const POST_WINDOW_MS = 60_000;
const MAX_POSTS_PER_MIN_PER_IP = 5;

function normalizeUaFamily(ua: string): string {
  if (/android/i.test(ua)) return "android";
  if (/iphone|ipad|ipod/i.test(ua)) return "ios";
  if (/windows/i.test(ua)) return "windows";
  if (/mac os x|macintosh/i.test(ua)) return "macos";
  if (/linux/i.test(ua)) return "linux";
  return "other";
}

async function readTotalViews(db: D1DatabaseLike): Promise<number> {
  const row = (await db
    .prepare("SELECT total_views FROM site_view_totals WHERE id = 1 LIMIT 1")
    .first()) as { readonly total_views?: number } | null;
  const val = row?.total_views ?? 0;
  return Number.isFinite(val) && val >= 0 ? Math.trunc(val) : 0;
}

export function createViewsRouter(options: ViewsRouterOptions): Hono {
  const router = new Hono();
  const { db, saltSecret, deriveFromMaster, edgeKey } = options;
  const fallbackSalt = crypto.randomUUID();
  let derivedSaltPromise: Promise<string> | null = null;
  const postBuckets = new Map<string, RateBucket>();

  router.get("/", async (c) => {
    if (!db) {
      return c.json({ available: false, total: 0 }, 200);
    }
    try {
      const total = await readTotalViews(db);
      // Edge cache collapses bursts of readers into a single D1 read per PoP every 2 minutes.
      c.header("Cache-Control", "public, max-age=60, s-maxage=120");
      return c.json({ available: true, total });
    } catch (err: unknown) {
      console.error("[skyra-api] failed to read site views", {
        message: err instanceof Error ? err.message : "unknown"
      });
      return c.json({ available: false, total: 0 }, 200);
    }
  });

  router.post("/", async (c) => {
    if (!db) {
      return c.json({ available: false, total: 0, counted: false }, 200);
    }
    const ua = c.req.header("user-agent")?.trim() ?? "";
    if (!ua || BOT_UA_RE.test(ua)) {
      const total = await readTotalViews(db).catch(() => 0);
      return c.json({ available: true, total, counted: false }, 200);
    }

    const clientIp = getTrustedClientIp(c.req.raw.headers, edgeKey);
    const nowMs = Date.now();
    if (!consumeRateBucket(postBuckets, clientIp, MAX_POSTS_PER_MIN_PER_IP, POST_WINDOW_MS, nowMs)) {
      c.header("Retry-After", "60");
      return c.json({ error: "Too many view requests." }, 429);
    }

    try {
      const secret = saltSecret
        ? deriveFromMaster
          ? await (derivedSaltPromise ??= deriveDomainSecret(saltSecret, "site-views"))
          : saltSecret
        : fallbackSalt;
      const visitorHash = await sha256Hex(`${secret}:view:${clientIp}:${normalizeUaFamily(ua)}`);
      const ins = await db
        .prepare("INSERT OR IGNORE INTO site_view_visitors (visitor_hash, first_seen_at) VALUES (?, ?)")
        .bind(visitorHash, nowMs)
        .run();
      const inserted = Boolean(ins.meta?.changes && ins.meta.changes > 0);
      if (inserted) {
        await db
          .prepare(
            "INSERT INTO site_view_totals (id, total_views, updated_at) VALUES (1, 1, ?) " +
              "ON CONFLICT(id) DO UPDATE SET total_views = total_views + 1, updated_at = excluded.updated_at"
          )
          .bind(nowMs)
          .run();
      }
      const total = await readTotalViews(db);
      c.header("Cache-Control", "no-store");
      return c.json({ available: true, total, counted: inserted }, 200);
    } catch (err: unknown) {
      console.error("[skyra-api] failed to record site view", {
        message: err instanceof Error ? err.message : "unknown"
      });
      return c.json({ available: false, total: 0, counted: false }, 200);
    }
  });

  return router;
}
