import { computeMosaicPanels, type FramingConfig } from "@skyra/astro-core";

export interface ObservationEntry {
  readonly id: string;
  readonly name: string;
  readonly kind: string;
  readonly raHours: number;
  readonly decDeg: number;
  readonly magnitude: number;
  readonly moonSeparationDeg?: number;
  readonly unitPosition: { readonly x: number; readonly y: number; readonly z: number };
  readonly note: string;
  readonly savedAtMs: number;
}

const DB_NAME = "skyra_observations_db";
const STORE_NAME = "observations";
const LS_FALLBACK_KEY = "skyra_observations_v1";

function openObsDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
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

function readLocalFallback(): ObservationEntry[] {
  try {
    const raw = localStorage.getItem(LS_FALLBACK_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ObservationEntry[]) : [];
  } catch {
    return [];
  }
}

function writeLocalFallback(entries: readonly ObservationEntry[]): void {
  try {
    localStorage.setItem(LS_FALLBACK_KEY, JSON.stringify(entries));
  } catch {
    // Ignore storage quota errors gracefully.
  }
}

export async function loadObservationEntries(): Promise<ObservationEntry[]> {
  try {
    const db = await openObsDb();
    return await new Promise<ObservationEntry[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => {
        const list = (req.result as ObservationEntry[]).sort((a, b) => b.savedAtMs - a.savedAtMs);
        resolve(list);
      };
      req.onerror = () => {
        reject(req.error ?? new Error("Read failed"));
      };
    });
  } catch {
    return readLocalFallback().sort((a, b) => b.savedAtMs - a.savedAtMs);
  }
}

export async function upsertObservationEntry(entry: ObservationEntry): Promise<ObservationEntry[]> {
  try {
    const db = await openObsDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(entry);
      tx.oncomplete = () => {
        resolve();
      };
      tx.onerror = () => {
        reject(tx.error ?? new Error("Write failed"));
      };
    });
    return await loadObservationEntries();
  } catch {
    const current = readLocalFallback().filter((e) => e.id !== entry.id);
    const next = [entry, ...current];
    writeLocalFallback(next);
    return next;
  }
}

export async function removeObservationEntry(id: string): Promise<ObservationEntry[]> {
  try {
    const db = await openObsDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => {
        resolve();
      };
      tx.onerror = () => {
        reject(tx.error ?? new Error("Delete failed"));
      };
    });
    return await loadObservationEntries();
  } catch {
    const next = readLocalFallback().filter((e) => e.id !== id);
    writeLocalFallback(next);
    return next;
  }
}

function escapeCsvCell(value: string): string {
  const formulaSafe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${formulaSafe.replace(/"/g, '""')}"`;
}

export function buildObservationsCsv(entries: readonly ObservationEntry[]): string {
  const header = "Name,Kind,RA_Hours,Dec_Deg,Magnitude,Moon_Sep_Deg,Saved_ISO,Notes";
  const rows = entries.map((e) => {
    const safeName = escapeCsvCell(e.name);
    const safeNote = escapeCsvCell(e.note);
    const moonSep = e.moonSeparationDeg !== undefined ? e.moonSeparationDeg.toFixed(1) : "";
    return [
      safeName,
      e.kind,
      e.raHours.toFixed(5),
      e.decDeg.toFixed(5),
      e.magnitude.toFixed(2),
      moonSep,
      new Date(e.savedAtMs).toISOString(),
      safeNote
    ].join(",");
  });
  return [header, ...rows].join("\n");
}

function toNinaCoordinates(raHours: number, decDeg: number) {
  const raHoursFloor = Math.floor(raHours);
  const raRem = (raHours - raHoursFloor) * 60;
  const raMin = Math.floor(raRem);
  const raSec = Math.round((raRem - raMin) * 60);
  const decNeg = decDeg < 0;
  const decAbs = Math.abs(decDeg);
  const decDegFloor = Math.floor(decAbs);
  const decRem = (decAbs - decDegFloor) * 60;
  const decMin = Math.floor(decRem);
  const decSec = Math.round((decRem - decMin) * 60);
  return {
    RAHours: raHoursFloor,
    RAMinutes: raMin,
    RASeconds: raSec,
    NegativeDec: decNeg,
    DecDegrees: decDegFloor,
    DecMinutes: decMin,
    DecSeconds: decSec
  };
}

export function buildObservationsNinaJson(
  entries: readonly ObservationEntry[],
  framing?: FramingConfig
): string {
  const hasMosaic = framing && ((framing.mosaicCols ?? 1) > 1 || (framing.mosaicRows ?? 1) > 1);
  const payload = entries.flatMap((e) => {
    if (hasMosaic) {
      return computeMosaicPanels(e.raHours, e.decDeg, framing).map((panel) => ({
        Name: `${e.name} (${panel.label})`,
        Coordinates: toNinaCoordinates(panel.raHours, panel.decDeg),
        PositionAngle: framing.rotationDeg,
        Notes: e.note
      }));
    }
    return [
      {
        Name: e.name,
        Coordinates: toNinaCoordinates(e.raHours, e.decDeg),
        PositionAngle: framing?.rotationDeg ?? 0,
        Notes: e.note
      }
    ];
  });
  return JSON.stringify(payload, null, 2);
}

export function triggerTextDownload(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 500);
}
