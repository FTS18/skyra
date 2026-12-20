import type { TychoPackDefinition, TychoPackId } from "./platePackStore.ts";

export type LocalFolderPermissionState = "granted" | "prompt" | "denied" | "none";

export interface LocalFolderPackFile {
  readonly id: TychoPackId;
  readonly filename: string;
  readonly byteSize: number;
  readonly sha256: string;
}

export interface LocalFolderStatus {
  readonly supported: boolean;
  readonly folderName: string | null;
  readonly permission: LocalFolderPermissionState;
  readonly packs: readonly LocalFolderPackFile[];
}

interface FsPermissionHandle extends FileSystemDirectoryHandle {
  queryPermission?: (desc?: { readonly mode?: "read" | "readwrite" }) => Promise<PermissionState>;
  requestPermission?: (desc?: { readonly mode?: "read" | "readwrite" }) => Promise<PermissionState>;
}

interface WindowWithDirPicker {
  showDirectoryPicker?: (options?: {
    readonly id?: string;
    readonly mode?: "read" | "readwrite";
  }) => Promise<FsPermissionHandle>;
}

const FOLDER_DB_NAME = "skyra-plate-local-folder";
const FOLDER_DB_VERSION = 1;
const FOLDER_STORE = "handles";
const FOLDER_HANDLE_KEY = "dir";

export function isLocalPackFolderSupported(): boolean {
  if (typeof window === "undefined") return false;
  return typeof (window as unknown as WindowWithDirPicker).showDirectoryPicker === "function";
}

function openFolderDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(FOLDER_DB_NAME, FOLDER_DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(FOLDER_STORE)) {
        db.createObjectStore(FOLDER_STORE);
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

async function saveFolderHandle(handle: FsPermissionHandle): Promise<void> {
  const db = await openFolderDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(FOLDER_STORE, "readwrite");
      tx.objectStore(FOLDER_STORE).put(handle, FOLDER_HANDLE_KEY);
      tx.oncomplete = () => {
        resolve();
      };
      tx.onerror = () => {
        reject(tx.error ?? new Error("Failed to save local folder handle."));
      };
    });
  } finally {
    db.close();
  }
}

async function loadFolderHandle(): Promise<FsPermissionHandle | null> {
  try {
    const db = await openFolderDb();
    try {
      return await new Promise<FsPermissionHandle | null>((resolve, reject) => {
        const tx = db.transaction(FOLDER_STORE, "readonly");
        const req = tx.objectStore(FOLDER_STORE).get(FOLDER_HANDLE_KEY);
        req.onsuccess = () => {
          const val = req.result as unknown;
          resolve(
            val && typeof val === "object" && "getFileHandle" in val
              ? (val as FsPermissionHandle)
              : null
          );
        };
        req.onerror = () => {
          reject(req.error ?? new Error("Failed to read local folder handle."));
        };
      });
    } finally {
      db.close();
    }
  } catch {
    return null;
  }
}

export async function disconnectLocalPackFolder(): Promise<void> {
  try {
    const db = await openFolderDb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(FOLDER_STORE, "readwrite");
        tx.objectStore(FOLDER_STORE).delete(FOLDER_HANDLE_KEY);
        tx.oncomplete = () => {
          resolve();
        };
        tx.onerror = () => {
          reject(tx.error ?? new Error("Failed to clear local folder handle."));
        };
      });
    } finally {
      db.close();
    }
  } catch {
    // Ignore IDB errors when disconnecting.
  }
}

async function queryHandlePermission(handle: FsPermissionHandle): Promise<LocalFolderPermissionState> {
  try {
    if (typeof handle.queryPermission === "function") {
      return await handle.queryPermission({ mode: "read" });
    }
    return "granted";
  } catch {
    return "prompt";
  }
}

async function readLocalManifestShas(dir: FsPermissionHandle): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  try {
    const fh = await dir.getFileHandle("manifest.json");
    const text = await (await fh.getFile()).text();
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed !== "object" || parsed === null || !("packs" in parsed) || !Array.isArray(parsed.packs)) {
      return map;
    }
    for (const raw of parsed.packs as readonly unknown[]) {
      if (typeof raw !== "object" || raw === null) continue;
      const entry = raw as { readonly filename?: unknown; readonly sha256?: unknown };
      if (typeof entry.filename === "string" && typeof entry.sha256 === "string") {
        map.set(entry.filename, entry.sha256);
      }
    }
  } catch {
    // Optional manifest.json; .bin files still work without it.
  }
  return map;
}

async function scanFolderForPacks(
  dir: FsPermissionHandle,
  definitions: readonly TychoPackDefinition[]
): Promise<LocalFolderPackFile[]> {
  const shas = await readLocalManifestShas(dir);
  const found: LocalFolderPackFile[] = [];
  for (const def of definitions) {
    try {
      const fh = await dir.getFileHandle(def.filename);
      const file = await fh.getFile();
      if (file.size < 32) continue;
      found.push({
        id: def.id,
        filename: def.filename,
        byteSize: file.size,
        sha256: shas.get(def.filename) ?? ""
      });
    } catch {
      // File not present in this folder; skip.
    }
  }
  return found;
}

export async function getLocalPackFolderStatus(
  definitions: readonly TychoPackDefinition[]
): Promise<LocalFolderStatus> {
  const supported = isLocalPackFolderSupported();
  const handle = await loadFolderHandle();
  if (!handle) {
    return { supported, folderName: null, permission: "none", packs: [] };
  }
  const permission = await queryHandlePermission(handle);
  if (permission !== "granted") {
    return { supported, folderName: handle.name || "Local folder", permission, packs: [] };
  }
  const packs = await scanFolderForPacks(handle, definitions);
  return { supported, folderName: handle.name || "Local folder", permission: "granted", packs };
}

export async function pickAndConnectLocalPackFolder(
  definitions: readonly TychoPackDefinition[]
): Promise<LocalFolderStatus> {
  const picker = (window as unknown as WindowWithDirPicker).showDirectoryPicker;
  if (typeof picker !== "function") {
    throw new Error("Local folder access is not supported in this browser.");
  }
  const handle = await picker({ id: "skyra-plate-packs", mode: "read" });
  const packs = await scanFolderForPacks(handle, definitions);
  if (packs.length === 0) {
    throw new Error("No plate_index_*.bin pack files found in the selected folder.");
  }
  await saveFolderHandle(handle);
  return { supported: true, folderName: handle.name || "Local folder", permission: "granted", packs };
}

export async function requestLocalPackFolderPermission(
  definitions: readonly TychoPackDefinition[]
): Promise<LocalFolderStatus> {
  const handle = await loadFolderHandle();
  if (!handle) {
    return { supported: isLocalPackFolderSupported(), folderName: null, permission: "none", packs: [] };
  }
  let perm: LocalFolderPermissionState = "granted";
  if (typeof handle.requestPermission === "function") {
    perm = await handle.requestPermission({ mode: "read" });
  }
  if (perm !== "granted") {
    return { supported: isLocalPackFolderSupported(), folderName: handle.name || "Local folder", permission: perm, packs: [] };
  }
  const packs = await scanFolderForPacks(handle, definitions);
  return { supported: isLocalPackFolderSupported(), folderName: handle.name || "Local folder", permission: "granted", packs };
}

/**
 * Reads a pack binary directly from the connected local folder handle (works in both main thread and Web Worker).
 * Never prompts for permission; returns null if disconnected, ungranted, or missing.
 */
export async function readPackFromLocalFolder(filename: string): Promise<ArrayBuffer | null> {
  const handle = await loadFolderHandle();
  if (!handle) return null;
  const perm = await queryHandlePermission(handle);
  if (perm !== "granted") return null;
  try {
    const fh = await handle.getFileHandle(filename);
    const file = await fh.getFile();
    return await file.arrayBuffer();
  } catch {
    return null;
  }
}
