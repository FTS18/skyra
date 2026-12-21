/**
 * Cross-layer live production smoke check for Skyra Web, Worker API, Star Packs CDN, and Azure API.
 * Validates HTTP status, JSON schema invariants, single CORS header (preventing "*, *" regression),
 * and Cloudflare Pages 25 MiB per-file limits across every manifest chunk part.
 */

const DEFAULT_WEB_URL = "https://skyra.pages.dev";
const DEFAULT_GALLERY_API_URL = "https://skyra-api.dubeyananay.workers.dev";
const DEFAULT_PACKS_URL = "https://skyra-packs.pages.dev";
const DEFAULT_AZURE_API_URL = "https://skyra-api.salmonground-9be6f841.eastasia.azurecontainerapps.io";
const CLOUDFLARE_MAX_FILE_BYTES = 25 * 1024 * 1024;
const REQUEST_TIMEOUT_MS = 15_000;
const AZURE_TIMEOUT_MS = 65_000;

interface PackPart {
  readonly filename: string;
  readonly byteSize?: number;
}

interface PackEntry {
  readonly id: string;
  readonly filename: string;
  readonly parts?: readonly PackPart[];
}

function stripTrailingSlash(url: string): string {
  return url.replace(/\/+$/, "");
}

function assertSingleCorsStar(res: Response, label: string): void {
  const acao = res.headers.get("access-control-allow-origin");
  if (acao === null) {
    throw new Error(`${label}: missing Access-Control-Allow-Origin header`);
  }
  if (acao.includes(",") || acao.trim() !== "*") {
    throw new Error(`${label}: unexpected Access-Control-Allow-Origin header "${acao}"`);
  }
}

async function checkWeb(baseUrl: string): Promise<void> {
  const res = await fetch(`${baseUrl}/`, { method: "HEAD", signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`Web ${baseUrl}/ returned HTTP ${String(res.status)}`);
  console.log(`[ok] web: HTTP ${String(res.status)}`);
}

async function checkGalleryApi(baseUrl: string): Promise<void> {
  const likesRes = await fetch(`${baseUrl}/api/gallery?sort=likes`, {
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  });
  if (!likesRes.ok) throw new Error(`Gallery likes feed returned HTTP ${String(likesRes.status)}`);
  const likesJson = (await likesRes.json()) as { readonly available?: boolean; readonly items?: unknown[] };
  if (likesJson.available !== true || !Array.isArray(likesJson.items)) {
    throw new Error("Gallery likes feed returned unexpected payload");
  }

  const atlasRes = await fetch(`${baseUrl}/api/gallery/atlas?ra=81.2&dec=1.6&radiusDeg=10`, {
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  });
  if (!atlasRes.ok) throw new Error(`Gallery atlas returned HTTP ${String(atlasRes.status)}`);
  const atlasJson = (await atlasRes.json()) as { readonly available?: boolean; readonly items?: unknown[] };
  if (atlasJson.available !== true || !Array.isArray(atlasJson.items)) {
    throw new Error("Gallery atlas returned unexpected payload");
  }

  console.log(
    `[ok] gallery-api: likes=${String(likesJson.items.length)}, atlas=${String(atlasJson.items.length)}`
  );
}

async function checkPacksCdn(baseUrl: string, checkAllParts: boolean): Promise<void> {
  const manifestUrl = `${baseUrl}/manifest.json`;
  const res = await fetch(manifestUrl, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`Packs manifest returned HTTP ${String(res.status)}`);
  assertSingleCorsStar(res, "packs/manifest.json");

  const rawManifest: unknown = await res.json();
  if (
    typeof rawManifest !== "object" ||
    rawManifest === null ||
    !("packs" in rawManifest) ||
    !Array.isArray(rawManifest.packs) ||
    rawManifest.packs.length === 0
  ) {
    throw new Error("Packs manifest contains zero packs");
  }
  const packs = rawManifest.packs as readonly PackEntry[];

  let checkedParts = 0;
  for (const pack of packs) {
    const parts: readonly PackPart[] =
      Array.isArray(pack.parts) && pack.parts.length > 0 ? pack.parts : [{ filename: pack.filename }];
    const targets = checkAllParts ? parts : parts.slice(0, 1);
    for (const part of targets) {
      const partUrl = `${baseUrl}/${part.filename}`;
      const head = await fetch(partUrl, { method: "HEAD", signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
      if (!head.ok) {
        throw new Error(`Pack part ${part.filename} returned HTTP ${String(head.status)}`);
      }
      assertSingleCorsStar(head, part.filename);
      const cl = Number(head.headers.get("content-length") ?? "0");
      if (Number.isFinite(cl) && cl >= CLOUDFLARE_MAX_FILE_BYTES) {
        throw new Error(`Pack part ${part.filename} exceeds 25 MiB (${String(cl)} bytes)`);
      }
      checkedParts += 1;
    }
  }

  console.log(
    `[ok] packs-cdn: ${String(packs.length)} packs, ${String(checkedParts)} parts verified (< 25 MiB, single CORS *)`
  );
}

async function checkAzureApi(baseUrl: string): Promise<void> {
  const allowedOrigin = "https://skyra.pages.dev";
  const res = await fetch(`${baseUrl}/health`, {
    headers: { Origin: allowedOrigin },
    signal: AbortSignal.timeout(AZURE_TIMEOUT_MS)
  });
  if (!res.ok) throw new Error(`Azure /health returned HTTP ${String(res.status)}`);
  const acao = res.headers.get("access-control-allow-origin");
  if (acao !== allowedOrigin) {
    throw new Error(`azure/health: expected Access-Control-Allow-Origin "${allowedOrigin}", got "${String(acao)}"`);
  }
  const json = (await res.json()) as { readonly status?: string };
  if (json.status !== "ok") throw new Error(`Azure /health returned status=${String(json.status)}`);
  console.log(`[ok] azure-api: status=${json.status} (allowlist CORS=${acao})`);
}

async function main(): Promise<void> {
  const skipAzure = process.argv.includes("--skip-azure");
  const checkAllParts = process.argv.includes("--all-parts");
  const webUrl = stripTrailingSlash(process.env["SKYRA_SMOKE_WEB_URL"] ?? DEFAULT_WEB_URL);
  const galleryUrl = stripTrailingSlash(
    process.env["SKYRA_SMOKE_GALLERY_URL"] ?? DEFAULT_GALLERY_API_URL
  );
  const packsUrl = stripTrailingSlash(process.env["SKYRA_SMOKE_PACKS_URL"] ?? DEFAULT_PACKS_URL);
  const azureUrl = stripTrailingSlash(process.env["SKYRA_SMOKE_AZURE_URL"] ?? DEFAULT_AZURE_API_URL);

  await checkWeb(webUrl);
  await checkGalleryApi(galleryUrl);
  await checkPacksCdn(packsUrl, checkAllParts);
  if (!skipAzure) {
    await checkAzureApi(azureUrl);
  }
  console.log("All live smoke checks passed.");
}

main().catch((err: unknown) => {
  console.error(`SMOKE CHECK FAILED: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
