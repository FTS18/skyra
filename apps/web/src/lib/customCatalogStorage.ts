import { parseCustomCatalogText, raDecToUnitCartesian, type CustomTargetEntry } from "@skyra/astro-core";
import type { DsoCatalogItem } from "@skyra/sky-engine";

const STORAGE_KEY = "skyra.custom_catalog.v1";

interface StoredCustomEntry {
  readonly id: string;
  readonly name: string;
  readonly raHours: number;
  readonly decDeg: number;
  readonly mag: number;
  readonly type: string;
}

export function loadStoredCustomCatalog(): readonly CustomTargetEntry[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const entries: CustomTargetEntry[] = [];
    for (const item of parsed) {
      if (
        typeof item === "object" &&
        item !== null &&
        typeof (item as StoredCustomEntry).name === "string" &&
        typeof (item as StoredCustomEntry).raHours === "number" &&
        typeof (item as StoredCustomEntry).decDeg === "number"
      ) {
        const s = item as StoredCustomEntry;
        entries.push({
          id: typeof s.id === "string" ? s.id : `custom-${s.name}`,
          name: s.name,
          raHours: s.raHours,
          decDeg: s.decDeg,
          mag: typeof s.mag === "number" ? s.mag : 9.5,
          type: typeof s.type === "string" ? s.type : "Custom",
          unitPosition: raDecToUnitCartesian(s.raHours, s.decDeg)
        });
      }
    }
    return entries;
  } catch {
    return [];
  }
}

export function saveStoredCustomCatalog(entries: readonly CustomTargetEntry[]): void {
  try {
    const compact: StoredCustomEntry[] = entries.map((e) => ({
      id: e.id,
      name: e.name,
      raHours: e.raHours,
      decDeg: e.decDeg,
      mag: e.mag,
      type: e.type
    }));
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(compact));
  } catch {
    // Ignore storage quota / private-browsing failures cleanly.
  }
}

export function importAndMergeCustomCatalog(
  rawText: string,
  existing: readonly CustomTargetEntry[]
): {
  readonly merged: readonly CustomTargetEntry[];
  readonly addedCount: number;
  readonly skippedLines: number;
} {
  const { entries, skippedLines } = parseCustomCatalogText(rawText);
  const byName = new Map<string, CustomTargetEntry>();
  for (const prev of existing) {
    byName.set(prev.name.toLowerCase(), prev);
  }
  let addedCount = 0;
  for (const next of entries) {
    const key = next.name.toLowerCase();
    if (!byName.has(key)) addedCount += 1;
    byName.set(key, next);
  }
  const merged = Array.from(byName.values());
  saveStoredCustomCatalog(merged);
  return { merged, addedCount, skippedLines };
}

export function customEntriesToDsoItems(entries: readonly CustomTargetEntry[]): DsoCatalogItem[] {
  return entries.map((e) => ({
    id: e.id,
    name: e.name,
    dsoType: e.type || "Custom",
    magnitude: e.mag,
    raHours: e.raHours,
    decDeg: e.decDeg,
    unitPosition: e.unitPosition
  }));
}
