import { QUAD_INDEX_MAGIC } from "@skyra/astro-core";
import {
  fetchAndAssembleParts,
  resolveRelativeAssetUrl,
  type ChunkedBinaryPart
} from "./chunkedBinaryFetch.ts";
import {
  getLocalPackFolderStatus,
  readPackFromLocalFolder,
  type LocalFolderPackFile
} from "./localPackFolder.ts";

export type TychoPackId = "gaia_03" | "tycho_05" | "tycho_10" | "tycho_20";

export interface TychoPackDefinition {
  readonly id: TychoPackId;
  readonly filename: string;
  readonly label: string;
  readonly fovRangeDeg: string;
  readonly magLimit: number;
  readonly approxSizeLabel: string;
}

export interface TychoPackManifestEntry {
  readonly id: TychoPackId;
  readonly filename: string;
  readonly label: string;
  readonly fovRangeDeg: string;
  readonly magLimit: number;
  readonly starCount: number;
  readonly quadCount: number;
  readonly byteSize: number;
  readonly sha256: string;
  readonly parts?: readonly ChunkedBinaryPart[];
}

export interface TychoPackManifest {
  readonly version: number;
  readonly catalog: string;
  readonly generatedAt: string;
  readonly packs: readonly TychoPackManifestEntry[];
}

export interface InstalledPackRecord {
  readonly id: TychoPackId;
  readonly byteSize: number;
  readonly sha256: string;
  readonly installedAt: number;
  readonly storage: "opfs" | "indexeddb" | "stream" | "local";
  readonly partsCount?: number;
}

export const TYCHO_PACK_DEFINITIONS: readonly TychoPackDefinition[] = [
  {
    id: "tycho_20",
    filename: "plate_index_tycho_20.bin",
    label: "Wide Scope",
    fovRangeDeg: "0.95°–2.1°",
    magLimit: 10.8,
    approxSizeLabel: "~30–50 MB"
  },
  {
    id: "tycho_10",
    filename: "plate_index_tycho_10.bin",
    label: "Narrow Scope",
    fovRangeDeg: "0.48°–1.35°",
    magLimit: 11.4,
    approxSizeLabel: "~190–210 MB"
  },
  {
    id: "tycho_05",
    filename: "plate_index_tycho_05.bin",
    label: "Ultra-Narrow",
    fovRangeDeg: "0.22°–0.65°",
    magLimit: 11.8,
    approxSizeLabel: "~290–320 MB"
  },
  {
    id: "gaia_03",
    filename: "plate_index_gaia_03.bin",
    label: "Deep Sub-Deg",
    fovRangeDeg: "0.14°–0.55°",
    magLimit: 13.0,
    approxSizeLabel: "~590–605 MB"
  }
];

const IDB_NAME = "skyra-plate-packs";
const IDB_VERSION = 1;
const IDB_STORE = "packs";
const META_KEY = "skyra.tycho_packs.meta.v1";

interface MetaMap {
  [id: string]: InstalledPackRecord | undefined;
}

/**
 * Returns the configured self-hosted base URL for optional Tycho-2 SKQI packs,
 * or null when no pack host is configured.
 */
export function getPlatePackBaseUrl(): string | null {
  const raw = (import.meta.env.VITE_PLATE_PACK_BASE_URL as string | undefined)?.trim();
  if (!raw) return null;
  return raw.endsWith("/") ? raw : `${raw}/`;
}

function readMeta(): MetaMap {
  try {
    const raw = localStorage.getItem(META_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return {};
    return parsed as MetaMap;
  } catch {
    return {};
  }
}

function writeMeta(meta: MetaMap): void {
  try {
    localStorage.setItem(META_KEY, JSON.stringify(meta));
  } catch {
    // Storage quota or private mode: ignore metadata persistence failure.
  }
}

async function openOpfsDir(): Promise<FileSystemDirectoryHandle | null> {
  try {
    if (typeof navigator === "undefined" || !("storage" in navigator)) return null;
    if (typeof navigator.storage.getDirectory !== "function") return null;
    const root = await navigator.storage.getDirectory();
    return await root.getDirectoryHandle("skyra-plate-packs", { create: true });
  } catch {
    return null;
  }
}

function openPacksDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, IDB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => {
      resolve(req.result);
    };
    req.onerror = () => {
      reject(req.error ?? new Error("IndexedDB unavailable"));
    };
  });
}

async function writeIdbBuffer(id: TychoPackId, buffer: ArrayBuffer): Promise<void> {
  const db = await openPacksDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, "readwrite");
      tx.objectStore(IDB_STORE).put(buffer, id);
      tx.oncomplete = () => {
        resolve();
      };
      tx.onerror = () => {
        reject(tx.error ?? new Error("IndexedDB write failed"));
      };
    });
  } finally {
    db.close();
  }
}

async function readIdbBuffer(id: TychoPackId): Promise<ArrayBuffer | null> {
  const db = await openPacksDb();
  try {
    return await new Promise<ArrayBuffer | null>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, "readonly");
      const req = tx.objectStore(IDB_STORE).get(id);
      req.onsuccess = () => {
        resolve(req.result instanceof ArrayBuffer ? req.result : null);
      };
      req.onerror = () => {
        reject(req.error ?? new Error("IndexedDB read failed"));
      };
    });
  } finally {
    db.close();
  }
}

async function deleteIdbBuffer(id: TychoPackId): Promise<void> {
  const db = await openPacksDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, "readwrite");
      tx.objectStore(IDB_STORE).delete(id);
      tx.oncomplete = () => {
        resolve();
      };
      tx.onerror = () => {
        reject(tx.error ?? new Error("IndexedDB delete failed"));
      };
    });
  } finally {
    db.close();
  }
}

async function sha256Hex(buffer: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

function validateSkqiHeader(buffer: ArrayBuffer): void {
  if (buffer.byteLength < 32) {
    throw new Error("Downloaded pack is too small to be a valid SKQI index.");
  }
  const magic = new DataView(buffer).getUint32(0, true);
  if (magic !== QUAD_INDEX_MAGIC) {
    throw new Error(`Invalid SKQI magic header (0x${magic.toString(16)}).`);
  }
}

export function listInstalledTychoPacks(): InstalledPackRecord[] {
  const meta = readMeta();
  const out: InstalledPackRecord[] = [];
  for (const def of TYCHO_PACK_DEFINITIONS) {
    const rec = meta[def.id];
    if (rec) out.push(rec);
  }
  return out;
}

/**
 * Verifies localStorage metadata against actual OPFS/IndexedDB backing entries and prunes
 * any records whose cached binary payload was evicted by the browser.
 */
export interface StorageQuotaSummary {
  readonly usageBytes: number;
  readonly quotaBytes: number;
  readonly freeBytes: number;
  readonly persisted: boolean;
  readonly detailsLabel: string | null;
}

export async function getStorageQuotaSummary(): Promise<StorageQuotaSummary | null> {
  try {
    if (typeof navigator === "undefined" || !("storage" in navigator)) return null;
    if (typeof navigator.storage.estimate !== "function") return null;
    const est = await navigator.storage.estimate() as StorageEstimate & {
      readonly usageDetails?: Readonly<Record<string, number | undefined>>;
    };
    if (typeof est.quota !== "number" || typeof est.usage !== "number") return null;
    const persisted =
      typeof navigator.storage.persisted === "function"
        ? await navigator.storage.persisted().catch(() => false)
        : false;
    const parts: string[] = [];
    if (est.usageDetails) {
      for (const [k, v] of Object.entries(est.usageDetails)) {
        if (typeof v === "number" && v > 512 * 1024) {
          parts.push(`${k}: ${formatPackBytes(v)}`);
        }
      }
    }
    return {
      usageBytes: est.usage,
      quotaBytes: est.quota,
      freeBytes: Math.max(0, est.quota - est.usage),
      persisted,
      detailsLabel: parts.length > 0 ? parts.join(" · ") : null
    };
  } catch {
    return null;
  }
}

export function registerLocalFolderPacks(packs: readonly LocalFolderPackFile[]): InstalledPackRecord[] {
  const meta = readMeta();
  const now = Date.now();
  const added: InstalledPackRecord[] = [];
  for (const p of packs) {
    const rec: InstalledPackRecord = {
      id: p.id,
      byteSize: p.byteSize,
      sha256: p.sha256,
      installedAt: now,
      storage: "local"
    };
    meta[p.id] = rec;
    added.push(rec);
  }
  writeMeta(meta);
  return added;
}

export function clearLocalFolderPackRecords(): void {
  const meta = readMeta();
  const next: MetaMap = {};
  let changed = false;
  for (const [k, v] of Object.entries(meta)) {
    if (v?.storage === "local") {
      changed = true;
      continue;
    }
    next[k] = v;
  }
  if (changed) writeMeta(next);
}

export async function reconcileInstalledTychoPacks(): Promise<InstalledPackRecord[]> {
  const meta = readMeta();
  const dir = await openOpfsDir();
  const localStatus = await getLocalPackFolderStatus(TYCHO_PACK_DEFINITIONS);
  const localById = new Map(localStatus.packs.map((p) => [p.id, p]));
  const kept: MetaMap = {};
  const out: InstalledPackRecord[] = [];
  const validFiles = new Set<string>();
  let changed = false;

  for (const def of TYCHO_PACK_DEFINITIONS) {
    const rec = meta[def.id];
    if (!rec) continue;
    if (rec.storage === "local") {
      const found = localStatus.permission === "granted" ? localById.get(def.id) : undefined;
      if (!found) {
        changed = true;
        continue;
      }
      const nextRec: InstalledPackRecord =
        found.byteSize !== rec.byteSize || found.sha256 !== rec.sha256
          ? { ...rec, byteSize: found.byteSize, sha256: found.sha256 }
          : rec;
      if (nextRec !== rec) changed = true;
      kept[def.id] = nextRec;
      out.push(nextRec);
      continue;
    }
    if (rec.storage === "stream") {
      kept[def.id] = rec;
      out.push(rec);
      continue;
    }
    let exists = false;
    let existsInOpfs = false;
    const expectedParts = rec.partsCount ?? 1;
    if (dir) {
      try {
        if (expectedParts > 1) {
          for (let p = 0; p < expectedParts; p += 1) {
            await dir.getFileHandle(`${def.id}.part${String(p)}.bin`);
          }
          exists = true;
          existsInOpfs = true;
        } else {
          await dir.getFileHandle(`${def.id}.bin`);
          exists = true;
          existsInOpfs = true;
        }
      } catch {
        exists = false;
      }
    }
    // Remove duplicate IndexedDB copy once the pack is verified present in OPFS.
    if (existsInOpfs) {
      await deleteIdbBuffer(def.id).catch(() => undefined);
    }
    if (!exists) {
      try {
        const idbBuf = await readIdbBuffer(def.id);
        exists = idbBuf !== null && idbBuf.byteLength >= 32;
      } catch {
        exists = false;
      }
    }
    if (exists) {
      kept[def.id] = rec;
      out.push(rec);
      if (expectedParts > 1) {
        for (let p = 0; p < expectedParts; p += 1) {
          validFiles.add(`${def.id}.part${String(p)}.bin`);
        }
      } else {
        validFiles.add(`${def.id}.bin`);
      }
    } else {
      changed = true;
    }
  }
  // Remove orphaned partial/failed pack files from OPFS that aren't tracked in metadata.
  if (dir && typeof (dir as unknown as AsyncIterable<[string, FileSystemHandle]>)[Symbol.asyncIterator] === "function") {
    try {
      const staleNames: string[] = [];
      for await (const [name] of dir as unknown as AsyncIterable<[string, FileSystemHandle]>) {
        if (!validFiles.has(name)) staleNames.push(name);
      }
      for (const name of staleNames) {
        await dir.removeEntry(name).catch(() => undefined);
      }
    } catch {
      // Ignore iteration unsupported errors on older browsers.
    }
  }
  if (changed) writeMeta(kept);
  return out;
}

export function getInstalledTychoPackIds(): TychoPackId[] {
  const meta = readMeta();
  return TYCHO_PACK_DEFINITIONS.filter((d) => Boolean(meta[d.id])).map((d) => d.id);
}

const OPFS_PART_BYTES = 32 * 1024 * 1024;

const MAX_OPFS_PARTS = 256;

async function readOpfsMultiPart(dir: FileSystemDirectoryHandle, id: TychoPackId): Promise<ArrayBuffer | null> {
  const handles: { readonly file: File }[] = [];
  let totalBytes = 0;
  for (let p = 0; p < MAX_OPFS_PARTS; p += 1) {
    try {
      const handle = await dir.getFileHandle(`${id}.part${String(p)}.bin`);
      const file = await handle.getFile();
      handles.push({ file });
      totalBytes += file.size;
    } catch {
      break;
    }
  }
  if (handles.length === 0 || totalBytes < 32) return null;
  const merged = new Uint8Array(totalBytes);
  let offset = 0;
  for (const entry of handles) {
    const chunk = new Uint8Array(await entry.file.arrayBuffer());
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged.buffer;
}

async function removeAllOpfsPackFiles(dir: FileSystemDirectoryHandle, id: TychoPackId): Promise<void> {
  await dir.removeEntry(`${id}.bin`).catch(() => undefined);
  for (let p = 0; p < MAX_OPFS_PARTS; p += 1) {
    try {
      await dir.removeEntry(`${id}.part${String(p)}.bin`);
    } catch {
      break;
    }
  }
}

async function writeSingleOpfsPart(
  dir: FileSystemDirectoryHandle,
  filename: string,
  payload: Uint8Array<ArrayBuffer>
): Promise<void> {
  const handle = await dir.getFileHandle(filename, { create: true });
  const writable = await handle.createWritable({ keepExistingData: false });
  try {
    await withTimeout(writable.write(payload), OPFS_STREAM_WRITE_TIMEOUT_MS, `OPFS write (${filename})`);
    await withTimeout(writable.close(), OPFS_STREAM_WRITE_TIMEOUT_MS, `OPFS commit (${filename})`);
  } catch (err: unknown) {
    await writable.abort().catch(() => undefined);
    await dir.removeEntry(filename).catch(() => undefined);
    throw err;
  }
}

function concatChunks(chunks: Uint8Array[], totalBytes: number): Uint8Array<ArrayBuffer> {
  const merged = new Uint8Array(totalBytes);
  let offset = 0;
  for (let i = 0; i < chunks.length; i += 1) {
    const c = chunks[i];
    if (!c) continue;
    merged.set(c, offset);
    offset += c.byteLength;
    chunks[i] = new Uint8Array(0);
  }
  chunks.length = 0;
  return merged;
}

/**
 * Enables zero-quota direct streaming of a self-hosted pack into Worker memory once per session
 * when browser OPFS/IndexedDB refuses a large pack due to origin quota limits.
 */
export function enableStreamPackMode(entry: TychoPackManifestEntry): InstalledPackRecord {
  const record: InstalledPackRecord = {
    id: entry.id,
    byteSize: entry.byteSize,
    sha256: entry.sha256,
    installedAt: Date.now(),
    storage: "stream"
  };
  const meta = readMeta();
  meta[entry.id] = record;
  writeMeta(meta);
  return record;
}

/**
 * Loads a locally cached Tycho-2 / Gaia DR3 SKQI binary pack (single or chunked OPFS parts, or IndexedDB),
 * falling back to direct HTTP fetch from packBaseUrl when stream mode is enabled.
 */
export async function loadInstalledPackBuffer(
  id: TychoPackId,
  packBaseUrl?: string | null
): Promise<ArrayBuffer | null> {
  const def = TYCHO_PACK_DEFINITIONS.find((d) => d.id === id);
  if (def) {
    try {
      const localBuf = await readPackFromLocalFolder(def.filename);
      if (localBuf) {
        validateSkqiHeader(localBuf);
        return localBuf;
      }
    } catch {
      // Fall through to browser cache or stream if local read fails validation.
    }
  }
  const dir = await openOpfsDir();
  if (dir) {
    try {
      const handle = await dir.getFileHandle(`${id}.bin`);
      const file = await handle.getFile();
      const buf = await file.arrayBuffer();
      validateSkqiHeader(buf);
      return buf;
    } catch {
      // Check chunked multi-part OPFS files next.
    }
    try {
      const multi = await readOpfsMultiPart(dir, id);
      if (multi) {
        validateSkqiHeader(multi);
        return multi;
      }
    } catch {
      // Fall through to IndexedDB if multi-part read fails.
    }
  }
  try {
    const buf = await readIdbBuffer(id);
    if (buf) {
      validateSkqiHeader(buf);
      return buf;
    }
  } catch {
    // Fall through to optional direct pack host stream.
  }
  if (packBaseUrl && def) {
    try {
      const manifest = await fetchTychoPackManifest(packBaseUrl).catch(() => null);
      const manifestEntry = manifest?.packs.find((p) => p.id === id);
      if (manifestEntry?.parts && manifestEntry.parts.length > 0) {
        const buf = await fetchAndAssembleParts(packBaseUrl, manifestEntry.parts, manifestEntry.byteSize);
        validateSkqiHeader(buf);
        return buf;
      }
      const res = await fetch(resolveRelativeAssetUrl(def.filename, packBaseUrl));
      if (res.ok) {
        const buf = await res.arrayBuffer();
        validateSkqiHeader(buf);
        return buf;
      }
    } catch {
      return null;
    }
  }
  return null;
}

const manifestCache = new Map<string, Promise<TychoPackManifest>>();

export async function fetchTychoPackManifest(
  baseUrlOverride?: string
): Promise<TychoPackManifest> {
  const baseUrl = baseUrlOverride ?? getPlatePackBaseUrl();
  if (!baseUrl) {
    throw new Error("No self-hosted pack URL configured (VITE_PLATE_PACK_BASE_URL).");
  }
  const url = resolveRelativeAssetUrl("manifest.json", baseUrl);
  const cached = manifestCache.get(url);
  if (cached) return cached;
  const loader = (async (): Promise<TychoPackManifest> => {
    const res = await fetch(url, { signal: AbortSignal.timeout(12_000) });
    if (!res.ok) {
      throw new Error(`Pack manifest request failed (${String(res.status)}).`);
    }
    const parsed: unknown = await res.json();
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      !("packs" in parsed) ||
      !Array.isArray(parsed.packs)
    ) {
      throw new Error("Pack manifest JSON has an invalid shape.");
    }
    return parsed as TychoPackManifest;
  })().catch((err: unknown) => {
    manifestCache.delete(url);
    throw err;
  });
  manifestCache.set(url, loader);
  return loader;
}

export type PackDownloadPhase = "downloading" | "verifying" | "saving";

const OPFS_STREAM_WRITE_TIMEOUT_MS = 120_000;

async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`${label} timed out after ${String(Math.round(ms / 1000))}s.`));
        }, ms);
      })
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

async function checkStorageQuotaForPack(requiredBytes: number): Promise<void> {
  const summary = await getStorageQuotaSummary();
  if (!summary) return;
  if (summary.freeBytes < requiredBytes + 5 * 1024 * 1024) {
    throw new Error(
      `Browser quota low: ${formatPackBytes(summary.usageBytes)} used / ${formatPackBytes(summary.quotaBytes)} total (${formatPackBytes(summary.freeBytes)} free, need ${formatPackBytes(requiredBytes)}). Delete unused packs or clear site data.`
    );
  }
}

export async function downloadAndInstallTychoPack(
  entry: TychoPackManifestEntry,
  onProgress?: (receivedBytes: number, totalBytes: number) => void,
  signal?: AbortSignal,
  onPhase?: (phase: PackDownloadPhase) => void
): Promise<InstalledPackRecord> {
  const baseUrl = getPlatePackBaseUrl();
  if (!baseUrl) {
    throw new Error("No self-hosted pack URL configured (VITE_PLATE_PACK_BASE_URL).");
  }
  if (typeof navigator !== "undefined" && "storage" in navigator && typeof navigator.storage.persist === "function") {
    await navigator.storage.persist().catch(() => false);
  }
  await checkStorageQuotaForPack(entry.byteSize);
  const sourceUrls =
    entry.parts && entry.parts.length > 0
      ? entry.parts.map((p) => resolveRelativeAssetUrl(p.filename, baseUrl))
      : [resolveRelativeAssetUrl(entry.filename, baseUrl)];
  onPhase?.("downloading");
  const firstRes = await fetch(sourceUrls[0] ?? "", signal ? { signal } : undefined);
  if (!firstRes.ok) {
    throw new Error(`Pack download failed (${String(firstRes.status)}).`);
  }

  const firstContentLen = Number(firstRes.headers.get("content-length") ?? "0");
  const totalBytes =
    entry.byteSize > 0
      ? entry.byteSize
      : Number.isFinite(firstContentLen) && firstContentLen > 0
        ? firstContentLen
        : 0;

  const dir = await openOpfsDir();
  if (dir && firstRes.body && typeof firstRes.body.getReader === "function") {
    const useMultiPart = totalBytes > OPFS_PART_BYTES || sourceUrls.length > 1;
    await removeAllOpfsPackFiles(dir, entry.id);
    let received = 0;
    let partIdx = 0;
    let partChunks: Uint8Array[] = [];
    let partBytes = 0;
    let headerValidated = false;
    const flushPart = async () => {
      if (partBytes === 0) return;
      const mergedPart = concatChunks(partChunks, partBytes);
      partChunks = [];
      partBytes = 0;
      if (!headerValidated) {
        validateSkqiHeader(mergedPart.buffer);
        headerValidated = true;
      }
      const partName = useMultiPart ? `${entry.id}.part${String(partIdx)}.bin` : `${entry.id}.bin`;
      onPhase?.("saving");
      await writeSingleOpfsPart(dir, partName, mergedPart);
      partIdx += 1;
      onPhase?.("downloading");
    };

    try {
      for (let si = 0; si < sourceUrls.length; si += 1) {
        const res = si === 0 ? firstRes : await fetch(sourceUrls[si] ?? "", signal ? { signal } : undefined);
        if (!res.ok) {
          throw new Error(`Pack download failed (${String(res.status)}) on chunk ${String(si + 1)}.`);
        }
        if (!res.body || typeof res.body.getReader !== "function") {
          const buf = new Uint8Array(await res.arrayBuffer());
          partChunks.push(buf);
          partBytes += buf.byteLength;
          received += buf.byteLength;
          onProgress?.(received, totalBytes);
          if (partBytes >= OPFS_PART_BYTES) await flushPart();
          continue;
        }
        const reader = res.body.getReader();
        let next = await reader.read();
        while (!next.done) {
          if (signal?.aborted) {
            throw new DOMException("Download aborted", "AbortError");
          }
          const chunk = next.value;
          partChunks.push(chunk);
          partBytes += chunk.byteLength;
          received += chunk.byteLength;
          onProgress?.(received, totalBytes);
          if (partBytes >= OPFS_PART_BYTES) {
            await flushPart();
          }
          next = await reader.read();
        }
      }
      await flushPart();
    } catch (err: unknown) {
      await removeAllOpfsPackFiles(dir, entry.id);
      if (err instanceof DOMException && err.name === "QuotaExceededError") {
        const q = await getStorageQuotaSummary();
        const detail = q
          ? ` (${formatPackBytes(q.usageBytes)} used / ${formatPackBytes(q.quotaBytes)} quota, part #${String(partIdx)})`
          : "";
        throw new Error(
          `Browser storage quota exceeded${detail}. Delete unused packs, clear site data, or avoid Incognito.`
        );
      }
      throw err;
    }

    if (entry.byteSize > 0 && received !== entry.byteSize) {
      await removeAllOpfsPackFiles(dir, entry.id);
      throw new Error(
        `Pack size mismatch (${formatPackBytes(received)} vs expected ${formatPackBytes(entry.byteSize)}).`
      );
    }

    onPhase?.("verifying");
    const verifiedBuf = useMultiPart
      ? await readOpfsMultiPart(dir, entry.id)
      : await (async () => {
          const handle = await dir.getFileHandle(`${entry.id}.bin`);
          const file = await handle.getFile();
          return file.arrayBuffer();
        })();
    if (!verifiedBuf) {
      await removeAllOpfsPackFiles(dir, entry.id);
      throw new Error("Could not read back saved catalog pack from OPFS.");
    }
    const actualSha = await sha256Hex(verifiedBuf);
    if (entry.sha256 && actualSha.toLowerCase() !== entry.sha256.toLowerCase()) {
      await removeAllOpfsPackFiles(dir, entry.id);
      throw new Error("SHA-256 verification failed for downloaded catalog pack.");
    }

    const record: InstalledPackRecord = {
      id: entry.id,
      byteSize: received,
      sha256: actualSha,
      installedAt: Date.now(),
      storage: "opfs",
      ...(useMultiPart ? { partsCount: partIdx } : {})
    };
    const meta = readMeta();
    meta[entry.id] = record;
    writeMeta(meta);
    return record;
  }

  const chunks: Uint8Array[] = [];
  let received = 0;
  for (let si = 0; si < sourceUrls.length; si += 1) {
    const res = si === 0 ? firstRes : await fetch(sourceUrls[si] ?? "", signal ? { signal } : undefined);
    if (!res.ok) {
      throw new Error(`Pack download failed (${String(res.status)}) on chunk ${String(si + 1)}.`);
    }
    if (res.body && typeof res.body.getReader === "function") {
      const reader = res.body.getReader();
      let next = await reader.read();
      while (!next.done) {
        if (signal?.aborted) {
          throw new DOMException("Download aborted", "AbortError");
        }
        chunks.push(next.value);
        received += next.value.byteLength;
        onProgress?.(received, totalBytes);
        next = await reader.read();
      }
    } else {
      const arr = new Uint8Array(await res.arrayBuffer());
      chunks.push(arr);
      received += arr.byteLength;
      onProgress?.(received, Math.max(totalBytes, received));
    }
  }
  const buffer = concatChunks(chunks, received).buffer;

  onPhase?.("verifying");
  validateSkqiHeader(buffer);
  const actualSha = await sha256Hex(buffer);
  if (entry.sha256 && actualSha.toLowerCase() !== entry.sha256.toLowerCase()) {
    throw new Error("SHA-256 verification failed for downloaded catalog pack.");
  }

  onPhase?.("saving");
  await withTimeout(writeIdbBuffer(entry.id, buffer), OPFS_STREAM_WRITE_TIMEOUT_MS, "IndexedDB write");

  const record: InstalledPackRecord = {
    id: entry.id,
    byteSize: buffer.byteLength,
    sha256: actualSha,
    installedAt: Date.now(),
    storage: "indexeddb"
  };
  const meta = readMeta();
  meta[entry.id] = record;
  writeMeta(meta);
  return record;
}

export async function deleteInstalledTychoPack(id: TychoPackId): Promise<void> {
  const meta = readMeta();
  const existing = meta[id];
  if (existing?.storage !== "local") {
    const dir = await openOpfsDir();
    if (dir) {
      await removeAllOpfsPackFiles(dir, id);
    }
    await deleteIdbBuffer(id).catch(() => undefined);
  }
  const nextMeta: MetaMap = {};
  for (const [k, v] of Object.entries(meta)) {
    if (k !== id) nextMeta[k] = v;
  }
  writeMeta(nextMeta);
}

export function formatPackBytes(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  return mb >= 1 ? `${mb.toFixed(1)} MB` : `${String(Math.round(bytes / 1024))} KB`;
}
