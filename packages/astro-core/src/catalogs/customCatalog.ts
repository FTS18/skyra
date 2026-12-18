import type { CartesianVec3 } from "./spatialGrid.ts";
import { raDecToUnitCartesian } from "./spatialGrid.ts";

export interface CustomTargetEntry {
  readonly id: string;
  readonly name: string;
  readonly raHours: number;
  readonly decDeg: number;
  readonly mag: number;
  readonly type: string;
  readonly unitPosition: CartesianVec3;
}

function parseRaValue(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Match HMS forms: "05h 35m 17.3s", "05:35:17.3", "05 35 17.3"
  const hmsMatch = /^(\d{1,2})\s*[h:\s]\s*(\d{1,2})(?:\s*[m:\s]\s*(\d{1,2}(?:\.\d+)?))?\s*s?$/i.exec(trimmed);
  if (hmsMatch) {
    const h = Number(hmsMatch[1]);
    const m = Number(hmsMatch[2]);
    const s = hmsMatch[3] ? Number(hmsMatch[3]) : 0;
    if (!Number.isFinite(h) || !Number.isFinite(m) || !Number.isFinite(s) || h > 24 || m >= 60 || s >= 60) {
      return null;
    }
    return ((h + m / 60 + s / 3600) % 24 + 24) % 24;
  }

  // Decimal hours (0..24) or degrees with explicit "deg" / "°" suffix
  const isDeg = /°|deg/i.test(trimmed);
  const num = Number(trimmed.replace(/[^\d.+-]/g, ""));
  if (!Number.isFinite(num)) return null;
  if (isDeg || num > 24) {
    return (((num / 15) % 24) + 24) % 24;
  }
  return ((num % 24) + 24) % 24;
}

function parseDecValue(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const dmsMatch = /^([+-]?\d{1,2})\s*[d°:\s]\s*(\d{1,2})(?:\s*[m':\s]\s*(\d{1,2}(?:\.\d+)?))?\s*["s]?$/i.exec(trimmed);
  if (dmsMatch) {
    const dStr = dmsMatch[1] ?? "0";
    const sign = dStr.startsWith("-") ? -1 : 1;
    const d = Math.abs(Number(dStr));
    const m = Number(dmsMatch[2]);
    const s = dmsMatch[3] ? Number(dmsMatch[3]) : 0;
    if (!Number.isFinite(d) || !Number.isFinite(m) || !Number.isFinite(s) || d > 90 || m >= 60 || s >= 60) {
      return null;
    }
    const dec = sign * (d + m / 60 + s / 3600);
    return Math.max(-90, Math.min(90, dec));
  }

  const num = Number(trimmed.replace(/[^\d.+-]/g, ""));
  if (!Number.isFinite(num) || num < -90 || num > 90) return null;
  return num;
}

function splitDelimitedLine(line: string): string[] {
  if (line.includes("\t")) return line.split("\t").map((c) => c.trim());
  if (line.includes(";")) return line.split(";").map((c) => c.trim());
  // Basic CSV split respecting simple quoted fields
  const cols: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i] ?? "";
    const next = line[i + 1] ?? "";
    if (!inQuotes && ch === '"' && cur === "") {
      inQuotes = true;
    } else if (inQuotes && ch === '"' && (next === "," || next === "")) {
      inQuotes = false;
    } else if (ch === "," && !inQuotes) {
      cols.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  cols.push(cur.trim());
  return cols;
}

/**
 * Parses CSV/TSV/Stellarium/SkySafari-style target lists (`Name, RA, Dec[, Mag][, Type]`).
 */
export function parseCustomCatalogText(text: string): {
  readonly entries: readonly CustomTargetEntry[];
  readonly skippedLines: number;
} {
  const lines = text.split(/\r?\n/);
  const entries: CustomTargetEntry[] = [];
  let skippedLines = 0;

  for (let idx = 0; idx < lines.length; idx += 1) {
    const rawLine = lines[idx]?.trim() ?? "";
    if (!rawLine || rawLine.startsWith("#")) continue;

    const cols = splitDelimitedLine(rawLine);
    if (cols.length < 3) {
      skippedLines += 1;
      continue;
    }

    const firstLower = (cols[0] ?? "").toLowerCase();
    const secondLower = (cols[1] ?? "").toLowerCase();
    if (
      (firstLower === "name" || firstLower === "target" || firstLower === "object") &&
      (secondLower.includes("ra") || secondLower.includes("right"))
    ) {
      continue;
    }

    const name = (cols[0] ?? "").replace(/^["']|["']$/g, "").trim();
    const raHours = parseRaValue(cols[1] ?? "");
    const decDeg = parseDecValue(cols[2] ?? "");

    if (!name || raHours === null || decDeg === null) {
      skippedLines += 1;
      continue;
    }

    const rawMag = cols[3] ? Number(cols[3]) : NaN;
    const mag = Number.isFinite(rawMag) ? Math.max(-30, Math.min(25, rawMag)) : 9.5;
    const rawType = (cols[4] ?? "").replace(/^["']|["']$/g, "").trim();
    const type = rawType || "Custom";

    entries.push({
      id: `custom-${String(idx)}-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 28)}`,
      name,
      raHours,
      decDeg,
      mag,
      type,
      unitPosition: raDecToUnitCartesian(raHours, decDeg)
    });
  }

  return { entries, skippedLines };
}
