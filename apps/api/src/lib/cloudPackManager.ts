import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, open, readFile, rename, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  decodeBinaryQuadIndex,
  type OverlayDsoInput,
  type PlateIndexKind,
  type StarQuadIndex
} from "@skyra/astro-core";
import type { ApiEnv } from "./env.ts";

export type CloudPackId = "wide" | "mid" | "deep" | "tycho_20" | "tycho_10" | "tycho_05" | "gaia_03";

interface ChunkManifestPart {
  readonly filename: string;
  readonly byteSize: number;
  readonly sha256?: string;
}

interface ChunkManifestFile {
  readonly byteSize: number;
  readonly sha256?: string;
  readonly parts: readonly ChunkManifestPart[];
}

interface RemotePackManifestEntry {
  readonly id: string;
  readonly filename: string;
  readonly byteSize: number;
  readonly sha256?: string;
  readonly parts?: readonly ChunkManifestPart[];
}

interface RemotePackManifest {
  readonly packs: readonly RemotePackManifestEntry[];
}

const DEFAULT_PACK_BASE_URL = "https://skyra-packs.pages.dev/";
const BUNDLED_SMALL_PACKS = new Set<CloudPackId>(["wide", "mid", "deep", "tycho_20"]);
const ALL_PACKS: readonly CloudPackId[] = [
  "wide",
  "mid",
  "deep",
  "tycho_20",
  "tycho_10",
  "tycho_05",
  "gaia_03"
];
const PACK_FILENAME_BY_ID: Readonly<Record<CloudPackId, string>> = {
  wide: "plate_index_wide.bin",
  mid: "plate_index_mid.bin",
  deep: "plate_index_deep.bin",
  tycho_20: "plate_index_tycho_20.bin",
  tycho_10: "plate_index_tycho_10.bin",
  tycho_05: "plate_index_tycho_05.bin",
  gaia_03: "plate_index_gaia_03.bin"
};

function toArrayBuffer(buf: Buffer): ArrayBuffer {
  if (
    buf.buffer instanceof ArrayBuffer &&
    buf.byteOffset === 0 &&
    buf.byteLength === buf.buffer.byteLength
  ) {
    return buf.buffer;
  }
  const copy = new Uint8Array(buf.byteLength);
  copy.set(buf);
  return copy.buffer;
}

async function readExactZeroCopy(filePath: string): Promise<ArrayBuffer> {
  const info = await stat(filePath);
  const exact = Buffer.allocUnsafeSlow(info.size);
  const fh = await open(filePath, "r");
  try {
    let offset = 0;
    while (offset < info.size) {
      const { bytesRead } = await fh.read(exact, offset, info.size - offset, offset);
      if (bytesRead <= 0) break;
      offset += bytesRead;
    }
  } finally {
    await fh.close();
  }
  return toArrayBuffer(exact);
}

async function readLocalBinaryOrChunks(binPath: string): Promise<ArrayBuffer | null> {
  if (existsSync(binPath)) {
    return readExactZeroCopy(binPath);
  }
  const manifestPath = `${binPath}.chunks.json`;
  if (!existsSync(manifestPath)) return null;
  const manifest = JSON.parse(await readFile(manifestPath, "utf8")) as ChunkManifestFile;
  const dir = path.dirname(binPath);
  const totalSize =
    manifest.byteSize > 0
      ? manifest.byteSize
      : manifest.parts.reduce((acc, p) => acc + p.byteSize, 0);
  const merged = Buffer.allocUnsafeSlow(totalSize);
  let writeOff = 0;
  for (const part of manifest.parts) {
    const chunk = await readFile(path.join(dir, part.filename));
    chunk.copy(merged, writeOff);
    writeOff += chunk.byteLength;
  }
  if (manifest.byteSize > 0 && writeOff !== manifest.byteSize) {
    throw new Error(`Corrupted chunked index size for ${binPath}`);
  }
  return toArrayBuffer(merged);
}

const LIB_DIR = path.dirname(fileURLToPath(import.meta.url));

function resolveFirstExisting(candidates: readonly (string | undefined)[]): string {
  for (const c of candidates) {
    if (c && existsSync(c)) return path.resolve(c);
  }
  return path.resolve(candidates.find((c): c is string => Boolean(c)) ?? ".");
}

export class CloudPackManager {
  public readonly publicDataDir: string;
  public readonly astrometryDir: string;
  public readonly packCacheDir: string;
  public readonly wasmPkgDir: string;
  public readonly packBaseUrl: string | null;
  public readonly enabledPacks: ReadonlySet<CloudPackId>;
  private readonly lruMax: number;

  private readonly smallCache = new Map<CloudPackId, StarQuadIndex>();
  private readonly heavyLru = new Map<CloudPackId, StarQuadIndex>();
  private readonly inFlightLoads = new Map<CloudPackId, Promise<StarQuadIndex>>();
  private cachedManifestPromise: Promise<RemotePackManifest> | null = null;
  private cachedNamesPromise: Promise<Record<string, string>> | null = null;
  private cachedDsosPromise: Promise<readonly OverlayDsoInput[]> | null = null;

  public constructor(env: ApiEnv) {
    this.publicDataDir = resolveFirstExisting([
      env.SKYRA_PUBLIC_DATA_DIR,
      path.resolve(LIB_DIR, "../../../web/public/data"),
      path.resolve(process.cwd(), "data")
    ]);
    this.astrometryDir = path.join(this.publicDataDir, "astrometry");
    const repoTychoDir = path.resolve(LIB_DIR, "../../../../tools/data-pipeline/dist/tycho-packs");
    this.packCacheDir = env.SKYRA_PACK_CACHE_DIR
      ? path.resolve(env.SKYRA_PACK_CACHE_DIR)
      : existsSync(repoTychoDir)
        ? repoTychoDir
        : path.join(os.tmpdir(), "skyra-packs");
    this.wasmPkgDir = resolveFirstExisting([
      env.SKYRA_WASM_PKG_DIR,
      path.resolve(LIB_DIR, "../../../../packages/wasm-astrometry/pkg"),
      path.resolve(process.cwd(), "wasm-pkg")
    ]);
    const rawBase = env.SKYRA_PACK_BASE_URL ?? DEFAULT_PACK_BASE_URL;
    this.packBaseUrl = rawBase.length > 0 ? (rawBase.endsWith("/") ? rawBase : `${rawBase}/`) : null;
    this.lruMax = env.SKYRA_PACK_LRU_MAX;

    if (env.SKYRA_ENABLED_PACKS) {
      const requested = env.SKYRA_ENABLED_PACKS.split(",")
        .map((s) => s.trim())
        .filter((s): s is CloudPackId => ALL_PACKS.includes(s as CloudPackId));
      this.enabledPacks = new Set(requested.length > 0 ? requested : ALL_PACKS);
    } else {
      this.enabledPacks = new Set(ALL_PACKS);
    }
  }

  public getStatus() {
    const diskPacks = ALL_PACKS.filter((id) => {
      const name = PACK_FILENAME_BY_ID[id];
      const baseDir = id === "wide" || id === "mid" || id === "deep" ? this.astrometryDir : this.packCacheDir;
      return existsSync(path.join(baseDir, name)) || existsSync(path.join(baseDir, `${name}.chunks.json`));
    });
    return {
      cachedSmallPacks: [...this.smallCache.keys()],
      residentHeavyPacks: [...this.heavyLru.keys()],
      diskPacks,
      enabledPacks: [...this.enabledPacks],
      packBaseUrlConfigured: this.packBaseUrl !== null,
      lruMax: this.lruMax
    };
  }

  public loadStarNames(): Promise<Record<string, string>> {
    if (this.cachedNamesPromise) return this.cachedNamesPromise;
    this.cachedNamesPromise = readFile(path.join(this.publicDataDir, "stars_names.json"), "utf8")
      .then((raw) => JSON.parse(raw) as Record<string, string>)
      .catch(() => ({}));
    return this.cachedNamesPromise;
  }

  public loadDsos(): Promise<readonly OverlayDsoInput[]> {
    if (this.cachedDsosPromise) return this.cachedDsosPromise;
    this.cachedDsosPromise = readFile(path.join(this.publicDataDir, "dsos.json"), "utf8")
      .then((raw) => JSON.parse(raw) as readonly OverlayDsoInput[])
      .catch(() => []);
    return this.cachedDsosPromise;
  }

  public getLoadedOtherIndices(excludeId: PlateIndexKind): StarQuadIndex[] {
    const out: StarQuadIndex[] = [];
    for (const [id, idx] of this.smallCache) {
      if (id !== excludeId) out.push(idx);
    }
    for (const [id, idx] of this.heavyLru) {
      if (id !== excludeId) out.push(idx);
    }
    return out;
  }

  public async getIndex(id: CloudPackId): Promise<StarQuadIndex> {
    if (!this.enabledPacks.has(id)) {
      throw new Error(`Pack ${id} is disabled on this host.`);
    }
    const smallHit = this.smallCache.get(id);
    if (smallHit) return smallHit;

    const heavyHit = this.heavyLru.get(id);
    if (heavyHit) {
      // Refresh LRU recency before returning.
      this.heavyLru.delete(id);
      this.heavyLru.set(id, heavyHit);
      return heavyHit;
    }

    const active = this.inFlightLoads.get(id);
    if (active) return active;

    const loader = (async (): Promise<StarQuadIndex> => {
      // Evict old heavy pack BEFORE downloading/decoding the next one so 2 GiB containers never hold two at once.
      if (!BUNDLED_SMALL_PACKS.has(id)) {
        while (this.heavyLru.size >= this.lruMax) {
          const oldest = this.heavyLru.keys().next().value;
          if (!oldest) break;
          this.heavyLru.delete(oldest);
        }
      }
      const filename = PACK_FILENAME_BY_ID[id];
      const isBundled = id === "wide" || id === "mid" || id === "deep";
      const ab = isBundled
        ? await readLocalBinaryOrChunks(path.join(this.astrometryDir, filename))
        : await this.readOrDownloadExternalPack(id, filename);
      if (!ab) {
        throw new Error(`Cloud pack ${id} unavailable locally and no pack host configured.`);
      }
      const index = decodeBinaryQuadIndex(ab);
      if (BUNDLED_SMALL_PACKS.has(id)) {
        this.smallCache.set(id, index);
      } else {
        this.heavyLru.set(id, index);
      }
      return index;
    })();

    this.inFlightLoads.set(id, loader);
    try {
      return await loader;
    } finally {
      this.inFlightLoads.delete(id);
    }
  }

  private async fetchManifest(): Promise<RemotePackManifest> {
    if (this.cachedManifestPromise) return this.cachedManifestPromise;
    if (!this.packBaseUrl) {
      throw new Error("SKYRA_PACK_BASE_URL is not configured.");
    }
    const url = new URL("manifest.json", this.packBaseUrl).href;
    this.cachedManifestPromise = (async () => {
      const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
      if (!res.ok) throw new Error(`Remote manifest fetch failed (${String(res.status)})`);
      return (await res.json()) as RemotePackManifest;
    })().catch((err: unknown) => {
      this.cachedManifestPromise = null;
      throw err;
    });
    return this.cachedManifestPromise;
  }

  private async readOrDownloadExternalPack(id: CloudPackId, filename: string): Promise<ArrayBuffer | null> {
    const targetPath = path.join(this.packCacheDir, filename);
    const localHit = await readLocalBinaryOrChunks(targetPath);
    if (localHit) return localHit;
    if (!this.packBaseUrl) return null;

    const manifest = await this.fetchManifest();
    const entry = manifest.packs.find((p) => p.id === id);
    if (!entry) {
      throw new Error(`Pack ${id} missing from remote manifest.`);
    }

    const urls =
      entry.parts && entry.parts.length > 0
        ? entry.parts.map((part) => new URL(part.filename, this.packBaseUrl ?? undefined).href)
        : [new URL(entry.filename, this.packBaseUrl).href];

    await mkdir(this.packCacheDir, { recursive: true });
    const tmpPath = `${targetPath}.tmp-${String(process.pid)}-${String(Date.now())}`;
    const hasher = createHash("sha256");
    let totalBytes = 0;
    const fh = await open(tmpPath, "w");
    try {
      for (const url of urls) {
        const res = await fetch(url, { signal: AbortSignal.timeout(180_000) });
        if (!res.ok) {
          throw new Error(`Remote pack part download failed (${String(res.status)}): ${url}`);
        }
        const chunk = Buffer.from(await res.arrayBuffer());
        hasher.update(chunk);
        totalBytes += chunk.byteLength;
        await fh.write(chunk, 0, chunk.byteLength);
      }
    } finally {
      await fh.close();
    }

    if (entry.byteSize > 0 && totalBytes !== entry.byteSize) {
      throw new Error(`Pack ${id} byteSize mismatch (${String(totalBytes)} vs ${String(entry.byteSize)})`);
    }
    if (entry.sha256) {
      const actualSha = hasher.digest("hex");
      if (actualSha.toLowerCase() !== entry.sha256.toLowerCase()) {
        throw new Error(`Pack ${id} SHA-256 verification failed.`);
      }
    }

    await rename(tmpPath, targetPath);
    return readExactZeroCopy(targetPath);
  }
}
