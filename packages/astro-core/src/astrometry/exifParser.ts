import type { ExifPhotoMetadata } from "./types.ts";

const JPEG_SOI = 0xffd8;
const JPEG_SOS = 0xffda;
const JPEG_EOI = 0xffd9;
const JPEG_APP1 = 0xffe1;

const TAG_ORIENTATION = 0x0112;
const TAG_MAKE = 0x010f;
const TAG_MODEL = 0x0110;
const TAG_EXIF_IFD_PTR = 0x8769;
const TAG_GPS_IFD_PTR = 0x8825;
const TAG_DATE_TIME_ORIGINAL = 0x9003;
const TAG_OFFSET_TIME_ORIGINAL = 0x9011;
const TAG_FOCAL_LENGTH = 0x920a;
const TAG_FOCAL_LENGTH_35MM = 0xa405;
const TAG_GPS_LAT_REF = 0x0001;
const TAG_GPS_LAT = 0x0002;
const TAG_GPS_LON_REF = 0x0003;
const TAG_GPS_LON = 0x0004;
const TAG_GPS_TIME_STAMP = 0x0007;
const TAG_GPS_DATE_STAMP = 0x001d;

const TYPE_ASCII = 2;
const TYPE_SHORT = 3;
const TYPE_LONG = 4;
const TYPE_RATIONAL = 5;
const TYPE_SRATIONAL = 10;

const TYPE_BYTES: Readonly<Record<number, number>> = {
  1: 1,
  2: 1,
  3: 2,
  4: 4,
  5: 8,
  7: 1,
  9: 4,
  10: 8
};

const FULL_FRAME_HEIGHT_MM = 24;
const MAX_IFD_ENTRIES = 256;

const EMPTY_EXIF: ExifPhotoMetadata = {
  focalLengthMm: null,
  focalLength35mm: null,
  make: null,
  model: null,
  dateTimeMs: null,
  dateTimeOffsetLabel: null,
  hasExactUtcTime: false,
  latitudeDeg: null,
  longitudeDeg: null,
  orientation: 1,
  estimatedVerticalFovDeg: null
};

function readAscii(view: DataView, offset: number, count: number): string {
  const end = Math.min(view.byteLength, offset + count);
  let out = "";
  for (let i = offset; i < end; i += 1) {
    const ch = view.getUint8(i);
    if (ch === 0) break;
    out += String.fromCharCode(ch);
  }
  return out.trim();
}

function readRationals(
  view: DataView,
  offset: number,
  count: number,
  littleEndian: boolean,
  signed: boolean
): number[] {
  const out: number[] = [];
  for (let i = 0; i < count; i += 1) {
    const base = offset + i * 8;
    if (base + 8 > view.byteLength) break;
    const num = signed ? view.getInt32(base, littleEndian) : view.getUint32(base, littleEndian);
    const den = signed ? view.getInt32(base + 4, littleEndian) : view.getUint32(base + 4, littleEndian);
    if (den !== 0) {
      out.push(num / den);
    }
  }
  return out;
}

function parseExifOffsetMinutes(raw: string | null): { readonly minutes: number; readonly label: string } | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (trimmed === "Z" || trimmed === "z") {
    return { minutes: 0, label: "UTC" };
  }
  const m = /^([+-])(\d{2}):?(\d{2})$/.exec(trimmed);
  if (!m) return null;
  const sign = m[1] === "-" ? -1 : 1;
  const hours = Number(m[2]);
  const mins = Number(m[3]);
  if (hours > 14 || mins >= 60) return null;
  return { minutes: sign * (hours * 60 + mins), label: `${m[1] ?? "+"}${m[2] ?? "00"}:${m[3] ?? "00"}` };
}

function parseExifTimestampMs(raw: string, offsetRaw: string | null): {
  readonly ms: number | null;
  readonly offsetLabel: string | null;
  readonly hasExactUtc: boolean;
} {
  const m = /^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})$/.exec(raw.trim());
  if (!m) return { ms: null, offsetLabel: null, hasExactUtc: false };
  const year = Number(m[1]);
  const month = Number(m[2]) - 1;
  const day = Number(m[3]);
  const hour = Number(m[4]);
  const min = Number(m[5]);
  const sec = Number(m[6]);
  const parsedOffset = parseExifOffsetMinutes(offsetRaw);
  if (parsedOffset) {
    const utcMs = Date.UTC(year, month, day, hour, min, sec) - parsedOffset.minutes * 60_000;
    return Number.isFinite(utcMs)
      ? { ms: utcMs, offsetLabel: parsedOffset.label, hasExactUtc: true }
      : { ms: null, offsetLabel: null, hasExactUtc: false };
  }
  const localMs = new Date(year, month, day, hour, min, sec).getTime();
  return Number.isFinite(localMs)
    ? { ms: localMs, offsetLabel: null, hasExactUtc: false }
    : { ms: null, offsetLabel: null, hasExactUtc: false };
}

function parseGpsUtcTimestampMs(dateStamp: string | null, hms: readonly number[]): number | null {
  if (!dateStamp || hms.length < 3) return null;
  const m = /^(\d{4}):(\d{2}):(\d{2})$/.exec(dateStamp.trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]) - 1;
  const day = Number(m[3]);
  const totalSec = (hms[0] ?? 0) * 3600 + (hms[1] ?? 0) * 60 + (hms[2] ?? 0);
  if (!Number.isFinite(totalSec) || totalSec < 0 || totalSec > 86_405) return null;
  const ms = Date.UTC(year, month, day, 0, 0, 0) + Math.round(totalSec * 1000);
  return Number.isFinite(ms) ? ms : null;
}

function dmsToDecimalDeg(dms: readonly number[], ref: string | null): number | null {
  if (dms.length < 3) return null;
  const deg = (dms[0] ?? 0) + (dms[1] ?? 0) / 60 + (dms[2] ?? 0) / 3600;
  if (!Number.isFinite(deg) || Math.abs(deg) > 180) return null;
  const sign = ref === "S" || ref === "W" ? -1 : 1;
  return deg * sign;
}

interface ParsedIfdTag {
  readonly tag: number;
  readonly type: number;
  readonly count: number;
  readonly valueOffset: number;
  readonly inlineOffset: number;
}

function readIfdTags(
  view: DataView,
  tiffStart: number,
  ifdOffset: number,
  littleEndian: boolean
): ParsedIfdTag[] {
  const absOffset = tiffStart + ifdOffset;
  if (absOffset < tiffStart || absOffset + 2 > view.byteLength) return [];
  const count = Math.min(MAX_IFD_ENTRIES, view.getUint16(absOffset, littleEndian));
  const tags: ParsedIfdTag[] = [];
  for (let i = 0; i < count; i += 1) {
    const entryOffset = absOffset + 2 + i * 12;
    if (entryOffset + 12 > view.byteLength) break;
    const tag = view.getUint16(entryOffset, littleEndian);
    const type = view.getUint16(entryOffset + 2, littleEndian);
    const valCount = view.getUint32(entryOffset + 4, littleEndian);
    const unitBytes = TYPE_BYTES[type] ?? 1;
    const totalBytes = valCount * unitBytes;
    const inlineOffset = entryOffset + 8;
    const valueOffset =
      totalBytes <= 4 ? inlineOffset : tiffStart + view.getUint32(inlineOffset, littleEndian);
    if (valueOffset >= tiffStart && valueOffset + Math.min(totalBytes, 64) <= view.byteLength) {
      tags.push({ tag, type, count: valCount, valueOffset, inlineOffset });
    }
  }
  return tags;
}

function readScalarUint(
  view: DataView,
  tag: ParsedIfdTag,
  littleEndian: boolean
): number | null {
  if (tag.type === TYPE_SHORT && tag.inlineOffset + 2 <= view.byteLength) {
    return view.getUint16(tag.inlineOffset, littleEndian);
  }
  if (tag.type === TYPE_LONG && tag.inlineOffset + 4 <= view.byteLength) {
    return view.getUint32(tag.inlineOffset, littleEndian);
  }
  return null;
}

export function estimateVerticalFovFrom35mm(
  focalLength35mm: number | null,
  imageWidthPx?: number,
  imageHeightPx?: number
): number | null {
  if (!focalLength35mm || !Number.isFinite(focalLength35mm) || focalLength35mm <= 1) {
    return null;
  }
  // Standard 35mm equates focal length along the sensor horizontal/diagonal convention;
  // in portrait framing, vertical side corresponds to the 36mm long edge.
  const isPortrait =
    imageWidthPx !== undefined &&
    imageHeightPx !== undefined &&
    imageHeightPx > imageWidthPx;
  const sensorVerticalMm = isPortrait ? 36 : FULL_FRAME_HEIGHT_MM;
  const fovRad = 2 * Math.atan(sensorVerticalMm / (2 * focalLength35mm));
  const fovDeg = (fovRad * 180) / Math.PI;
  return fovDeg > 0.2 && fovDeg < 150 ? fovDeg : null;
}

function findTiffStartOffset(buffer: ArrayBuffer, view: DataView): number {
  if (buffer.byteLength < 12) return -1;

  // 1. JPEG APP1 Exif\0\0
  if (view.getUint16(0, false) === JPEG_SOI) {
    let offset = 2;
    while (offset + 4 <= view.byteLength) {
      const marker = view.getUint16(offset, false);
      offset += 2;
      if (marker === JPEG_SOS || marker === JPEG_EOI) break;
      if ((marker & 0xff00) !== 0xff00) break;
      if (offset + 2 > view.byteLength) break;
      const segLen = view.getUint16(offset, false);
      if (segLen < 2 || offset + segLen > view.byteLength) break;
      if (marker === JPEG_APP1 && segLen >= 16 && readAscii(view, offset + 2, 6) === "Exif") {
        return offset + 8;
      }
      offset += segLen;
    }
    return -1;
  }

  // 2. Raw TIFF / DNG header ("II" 0x002a or "MM" 0x002a)
  const bo = readAscii(view, 0, 2);
  if (bo === "II" && view.getUint16(2, true) === 42) return 0;
  if (bo === "MM" && view.getUint16(2, false) === 42) return 0;

  // 3. PNG eXIf chunk
  if (
    view.getUint32(0, false) === 0x89504e47 &&
    view.getUint32(4, false) === 0x0d0a1a0a
  ) {
    let off = 8;
    while (off + 12 <= view.byteLength) {
      const len = view.getUint32(off, false);
      const chunkType = readAscii(view, off + 4, 4);
      if (chunkType === "eXIf" && off + 8 + len <= view.byteLength) {
        return off + 8;
      }
      if (chunkType === "IEND") break;
      off += 12 + len;
    }
    return -1;
  }

  // 4. WebP RIFF/EXIF chunk
  if (readAscii(view, 0, 4) === "RIFF" && readAscii(view, 8, 4) === "WEBP") {
    let off = 12;
    while (off + 8 <= view.byteLength) {
      const fourcc = readAscii(view, off, 4);
      const size = view.getUint32(off + 4, true);
      if (fourcc === "EXIF" && off + 8 + 8 <= view.byteLength) {
        const hdr = readAscii(view, off + 8, 6);
        return hdr === "Exif" ? off + 14 : off + 8;
      }
      off += 8 + size + (size & 1);
    }
    return -1;
  }

  // 5. HEIC / AVIF ISO BMFF container: scan bounded header bytes for Exif\0\0 + valid TIFF magic.
  if (readAscii(view, 4, 4) === "ftyp") {
    const bytes = new Uint8Array(buffer);
    const limit = Math.min(bytes.length - 14, 1_500_000);
    for (let i = 12; i < limit; i += 1) {
      if (
        bytes[i] === 0x45 && // E
        bytes[i + 1] === 0x78 && // x
        bytes[i + 2] === 0x69 && // i
        bytes[i + 3] === 0x66 && // f
        bytes[i + 4] === 0x00 &&
        bytes[i + 5] === 0x00
      ) {
        const candidate = i + 6;
        const cbo = readAscii(view, candidate, 2);
        if (
          (cbo === "II" && view.getUint16(candidate + 2, true) === 42) ||
          (cbo === "MM" && view.getUint16(candidate + 2, false) === 42)
        ) {
          return candidate;
        }
      }
    }
  }

  return -1;
}

/**
 * Extracts EXIF focal length, timezone-aware timestamp, and GPS metadata from
 * JPEG, PNG (eXIf), WebP, TIFF/DNG, and HEIC/AVIF containers.
 */
export function parsePhotoExifMetadata(
  buffer: ArrayBuffer,
  imageWidthPx?: number,
  imageHeightPx?: number
): ExifPhotoMetadata {
  if (buffer.byteLength < 12) return EMPTY_EXIF;
  const view = new DataView(buffer);
  const tiffStart = findTiffStartOffset(buffer, view);

  if (tiffStart < 0 || tiffStart + 8 > view.byteLength) return EMPTY_EXIF;
  const byteOrder = readAscii(view, tiffStart, 2);
  const littleEndian = byteOrder === "II";
  if (!littleEndian && byteOrder !== "MM") return EMPTY_EXIF;
  if (view.getUint16(tiffStart + 2, littleEndian) !== 42) return EMPTY_EXIF;

  const ifd0Offset = view.getUint32(tiffStart + 4, littleEndian);
  const ifd0Tags = readIfdTags(view, tiffStart, ifd0Offset, littleEndian);

  let make: string | null = null;
  let model: string | null = null;
  let orientation = 1;
  let exifIfdOffset: number | null = null;
  let gpsIfdOffset: number | null = null;

  for (const tag of ifd0Tags) {
    if (tag.tag === TAG_MAKE && tag.type === TYPE_ASCII) {
      make = readAscii(view, tag.valueOffset, tag.count) || null;
    } else if (tag.tag === TAG_MODEL && tag.type === TYPE_ASCII) {
      model = readAscii(view, tag.valueOffset, tag.count) || null;
    } else if (tag.tag === TAG_ORIENTATION) {
      const val = readScalarUint(view, tag, littleEndian);
      if (val !== null && val >= 1 && val <= 8) orientation = val;
    } else if (tag.tag === TAG_EXIF_IFD_PTR) {
      exifIfdOffset = readScalarUint(view, tag, littleEndian);
    } else if (tag.tag === TAG_GPS_IFD_PTR) {
      gpsIfdOffset = readScalarUint(view, tag, littleEndian);
    }
  }

  let focalLengthMm: number | null = null;
  let focalLength35mm: number | null = null;
  let dateTimeRaw: string | null = null;
  let offsetTimeRaw: string | null = null;

  if (exifIfdOffset !== null) {
    const exifTags = readIfdTags(view, tiffStart, exifIfdOffset, littleEndian);
    for (const tag of exifTags) {
      if (
        tag.tag === TAG_FOCAL_LENGTH &&
        (tag.type === TYPE_RATIONAL || tag.type === TYPE_SRATIONAL)
      ) {
        const vals = readRationals(view, tag.valueOffset, 1, littleEndian, tag.type === TYPE_SRATIONAL);
        if (vals[0] !== undefined && vals[0] > 0) focalLengthMm = vals[0];
      } else if (tag.tag === TAG_FOCAL_LENGTH_35MM) {
        const val = readScalarUint(view, tag, littleEndian);
        if (val !== null && val > 0) focalLength35mm = val;
      } else if (tag.tag === TAG_DATE_TIME_ORIGINAL && tag.type === TYPE_ASCII) {
        dateTimeRaw = readAscii(view, tag.valueOffset, tag.count);
      } else if (tag.tag === TAG_OFFSET_TIME_ORIGINAL && tag.type === TYPE_ASCII) {
        offsetTimeRaw = readAscii(view, tag.valueOffset, tag.count);
      }
    }
  }

  let latRef: string | null = null;
  let lonRef: string | null = null;
  let latDms: number[] = [];
  let lonDms: number[] = [];
  let gpsDateStamp: string | null = null;
  let gpsTimeHms: number[] = [];

  if (gpsIfdOffset !== null) {
    const gpsTags = readIfdTags(view, tiffStart, gpsIfdOffset, littleEndian);
    for (const tag of gpsTags) {
      if (tag.tag === TAG_GPS_LAT_REF && tag.type === TYPE_ASCII) {
        latRef = readAscii(view, tag.valueOffset, tag.count);
      } else if (tag.tag === TAG_GPS_LON_REF && tag.type === TYPE_ASCII) {
        lonRef = readAscii(view, tag.valueOffset, tag.count);
      } else if (tag.tag === TAG_GPS_LAT && tag.type === TYPE_RATIONAL) {
        latDms = readRationals(view, tag.valueOffset, 3, littleEndian, false);
      } else if (tag.tag === TAG_GPS_LON && tag.type === TYPE_RATIONAL) {
        lonDms = readRationals(view, tag.valueOffset, 3, littleEndian, false);
      } else if (tag.tag === TAG_GPS_DATE_STAMP && tag.type === TYPE_ASCII) {
        gpsDateStamp = readAscii(view, tag.valueOffset, tag.count);
      } else if (tag.tag === TAG_GPS_TIME_STAMP && tag.type === TYPE_RATIONAL) {
        gpsTimeHms = readRationals(view, tag.valueOffset, 3, littleEndian, false);
      }
    }
  }

  const parsedDate = dateTimeRaw
    ? parseExifTimestampMs(dateTimeRaw, offsetTimeRaw)
    : { ms: null, offsetLabel: null, hasExactUtc: false };
  const gpsUtcMs = parseGpsUtcTimestampMs(gpsDateStamp, gpsTimeHms);
  const dateTimeMs = parsedDate.hasExactUtc ? parsedDate.ms : (gpsUtcMs ?? parsedDate.ms);
  const hasExactUtcTime = parsedDate.hasExactUtc || gpsUtcMs !== null;
  const dateTimeOffsetLabel = parsedDate.offsetLabel ?? (gpsUtcMs !== null ? "GPS UTC" : null);

  const latitudeDeg = dmsToDecimalDeg(latDms, latRef);
  const longitudeDeg = dmsToDecimalDeg(lonDms, lonRef);
  const estimatedVerticalFovDeg = estimateVerticalFovFrom35mm(
    focalLength35mm,
    imageWidthPx,
    imageHeightPx
  );

  return {
    focalLengthMm,
    focalLength35mm,
    make,
    model,
    dateTimeMs,
    dateTimeOffsetLabel,
    hasExactUtcTime,
    latitudeDeg,
    longitudeDeg,
    orientation,
    estimatedVerticalFovDeg
  };
}

export const parseJpegExifMetadata = parsePhotoExifMetadata;
