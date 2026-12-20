import {
  computePixelScaleArcsec,
  formatFitsWcsHeader,
  type PlateSolveSolution,
  type UnmatchedTransient
} from "@skyra/astro-core";

export interface SolveHistoryEntry {
  readonly id: string;
  readonly savedAtMs: number;
  readonly photoName: string;
  readonly width: number;
  readonly height: number;
  readonly centerRaHours: number;
  readonly centerDecDeg: number;
  readonly fovWidthDeg: number;
  readonly fovHeightDeg: number;
  readonly pixelScaleArcsec: number;
  readonly rollDeg: number;
  readonly residualRmsPx: number;
  readonly wcsHeader: string;
  readonly thumbnailUrl: string | null;
  readonly unmatchedTransients?: readonly UnmatchedTransient[];
}

const DB_NAME = "skyra-solve-history";
const DB_VERSION = 1;
const STORE_NAME = "solves";
const MAX_HISTORY_ENTRIES = 20;

function openHistoryDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "id" });
      }
    };
    req.onsuccess = () => {
      resolve(req.result);
    };
    req.onerror = () => {
      reject(req.error ?? new Error("IndexedDB open failed"));
    };
  });
}

function makeThumbnailDataUrl(image: HTMLImageElement | null): string | null {
  if (!image || image.naturalWidth <= 0 || image.naturalHeight <= 0) return null;
  try {
    const maxW = 160;
    const scale = Math.min(1, maxW / image.naturalWidth);
    const w = Math.max(32, Math.round(image.naturalWidth * scale));
    const h = Math.max(24, Math.round(image.naturalHeight * scale));
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const ctx = c.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(image, 0, 0, w, h);
    return c.toDataURL("image/jpeg", 0.72);
  } catch {
    return null;
  }
}

export async function loadSolveHistory(): Promise<SolveHistoryEntry[]> {
  try {
    const db = await openHistoryDb();
    return await new Promise<SolveHistoryEntry[]>((resolve) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => {
        const items = (Array.isArray(req.result) ? req.result : []) as SolveHistoryEntry[];
        items.sort((a, b) => b.savedAtMs - a.savedAtMs);
        resolve(items);
      };
      req.onerror = () => {
        resolve([]);
      };
      tx.oncomplete = () => {
        db.close();
      };
    });
  } catch {
    return [];
  }
}

export async function saveSolveToHistory(
  photoName: string,
  solution: PlateSolveSolution,
  image: HTMLImageElement | null
): Promise<SolveHistoryEntry[]> {
  const entry: SolveHistoryEntry = {
    id: `${photoName}-${String(Math.round(solution.centerRaHours * 1000))}-${String(Math.round(solution.centerDecDeg * 100))}`,
    savedAtMs: Date.now(),
    photoName,
    width: solution.projection.width,
    height: solution.projection.height,
    centerRaHours: solution.centerRaHours,
    centerDecDeg: solution.centerDecDeg,
    fovWidthDeg: solution.fovWidthDeg,
    fovHeightDeg: solution.fovHeightDeg,
    pixelScaleArcsec: computePixelScaleArcsec(solution),
    rollDeg: solution.rollDeg,
    residualRmsPx: solution.residualRmsPx,
    wcsHeader: formatFitsWcsHeader(solution, photoName),
    thumbnailUrl: makeThumbnailDataUrl(image),
    unmatchedTransients: solution.unmatchedTransients ?? []
  };
  try {
    const db = await openHistoryDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      store.put(entry);
      const getAllReq = store.getAll();
      getAllReq.onsuccess = () => {
        const all = (Array.isArray(getAllReq.result) ? getAllReq.result : []) as SolveHistoryEntry[];
        all.sort((a, b) => b.savedAtMs - a.savedAtMs);
        for (const old of all.slice(MAX_HISTORY_ENTRIES)) {
          store.delete(old.id);
        }
      };
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    });
  } catch {
    // Ignore storage quota/availability failures cleanly.
  }
  return loadSolveHistory();
}

export async function deleteSolveHistoryEntry(id: string): Promise<SolveHistoryEntry[]> {
  try {
    const db = await openHistoryDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    });
  } catch {
    // Ignore storage errors cleanly.
  }
  return loadSolveHistory();
}
