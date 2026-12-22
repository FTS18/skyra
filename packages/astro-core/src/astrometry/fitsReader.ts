import type { ExifPhotoMetadata } from "./types.ts";

export interface ParsedFitsImage {
  readonly width: number;
  readonly height: number;
  /** Linear floating-point luminance normalized to 0..255 scale for consistent SNR extraction. */
  readonly linearLum: Float32Array;
  /** Auto-stretched RGBA preview buffer (MAD + asinh stretch) suitable for canvas rendering. */
  readonly previewRgba: Uint8ClampedArray;
  readonly exif: ExifPhotoMetadata;
  readonly keywords: Readonly<Record<string, string>>;
}

const FITS_BLOCK_BYTES = 2880;
const FITS_CARD_BYTES = 80;

function readFitsAsciiCard(bytes: Uint8Array, offset: number): string {
  let s = "";
  for (let i = 0; i < FITS_CARD_BYTES; i += 1) {
    s += String.fromCharCode(bytes[offset + i] ?? 32);
  }
  return s;
}

function parseFitsValue(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith("'")) {
    const endQuote = trimmed.indexOf("'", 1);
    return (endQuote > 0 ? trimmed.slice(1, endQuote) : trimmed.slice(1)).trim();
  }
  const slashIdx = trimmed.indexOf("/");
  return (slashIdx >= 0 ? trimmed.slice(0, slashIdx) : trimmed).trim();
}

function parseFitsDateMs(raw: string | undefined): number | null {
  if (!raw) return null;
  const iso = raw.trim().endsWith("Z") || /[+-]\d{2}:\d{2}$/.test(raw.trim())
    ? raw.trim()
    : `${raw.trim()}Z`;
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? parsed : null;
}

function parseFitsKeywordFloat(keywords: Readonly<Record<string, string>>, keys: readonly string[]): number | null {
  for (const key of keys) {
    const val = keywords[key];
    if (!val) continue;
    const n = Number.parseFloat(val);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

export function isFitsBuffer(buffer: ArrayBuffer): boolean {
  if (buffer.byteLength < FITS_BLOCK_BYTES) return false;
  const b = new Uint8Array(buffer, 0, 8);
  return (
    b[0] === 0x53 && // S
    b[1] === 0x49 && // I
    b[2] === 0x4d && // M
    b[3] === 0x50 && // P
    b[4] === 0x4c && // L
    b[5] === 0x45 && // E
    b[6] === 0x20 &&
    b[7] === 0x20
  );
}

/**
 * Parses standard single-HDU linear FITS astronomical frames (8/16/32/-32/-64 BITPIX,
 * 2D mono or 3D RGB) without external libraries, preserving linear pixel intensities
 * and generating an auto-stretched preview RGBA buffer.
 */
export function parseFitsBuffer(buffer: ArrayBuffer): ParsedFitsImage {
  if (!isFitsBuffer(buffer)) {
    throw new Error("Invalid FITS file: missing SIMPLE header.");
  }

  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const keywords: Record<string, string> = {};
  let headerOffset = 0;
  let foundEnd = false;

  while (headerOffset + FITS_BLOCK_BYTES <= bytes.length && !foundEnd) {
    for (let card = 0; card < FITS_BLOCK_BYTES; card += FITS_CARD_BYTES) {
      const line = readFitsAsciiCard(bytes, headerOffset + card);
      const key = line.slice(0, 8).trim().toUpperCase();
      if (key === "END") {
        foundEnd = true;
        break;
      }
      if (line[8] === "=" && line[9] === " ") {
        keywords[key] = parseFitsValue(line.slice(10));
      }
    }
    headerOffset += FITS_BLOCK_BYTES;
  }

  if (!foundEnd) {
    throw new Error("Corrupted FITS file: missing END header card.");
  }

  const bitpix = Math.round(parseFitsKeywordFloat(keywords, ["BITPIX"]) ?? 0);
  const naxis = Math.round(parseFitsKeywordFloat(keywords, ["NAXIS"]) ?? 0);
  const width = Math.round(parseFitsKeywordFloat(keywords, ["NAXIS1"]) ?? 0);
  const height = Math.round(parseFitsKeywordFloat(keywords, ["NAXIS2"]) ?? 0);
  const planes = naxis >= 3 ? Math.round(parseFitsKeywordFloat(keywords, ["NAXIS3"]) ?? 1) : 1;
  const bscale = parseFitsKeywordFloat(keywords, ["BSCALE"]) ?? 1;
  const bzero = parseFitsKeywordFloat(keywords, ["BZERO"]) ?? 0;

  if (![8, 16, 32, -32, -64].includes(bitpix) || width * height > 100_000_000) {
    throw new Error("Unsupported FITS format or image too large.");
  }

  if (width < 16 || height < 16 || naxis < 2 || (planes !== 1 && planes !== 3)) {
    throw new Error("Unsupported FITS dimensions (expected 2D mono or 3-plane RGB image).");
  }

  const bytesPerSample = Math.abs(bitpix) / 8;
  const planePixels = width * height;
  const totalSamples = planePixels * planes;
  if (headerOffset + totalSamples * bytesPerSample > buffer.byteLength) {
    throw new Error("Corrupted FITS file: image payload is truncated.");
  }

  const readSample = (sampleIdx: number): number => {
    const off = headerOffset + sampleIdx * bytesPerSample;
    let raw = 0;
    if (bitpix === 8) raw = view.getUint8(off);
    else if (bitpix === 16) raw = view.getInt16(off, false);
    else if (bitpix === 32) raw = view.getInt32(off, false);
    else if (bitpix === -32) raw = view.getFloat32(off, false);
    else if (bitpix === -64) raw = view.getFloat64(off, false);
    else throw new Error(`Unsupported FITS BITPIX: ${String(bitpix)}`);
    return Number.isFinite(raw) ? raw * bscale + bzero : 0;
  };

  // Flip Y so top-left origin matches HTML Canvas / Skyra astrometry conventions.
  const rawLum = new Float32Array(planePixels);
  const rawR = planes === 3 ? new Float32Array(planePixels) : rawLum;
  const rawG = planes === 3 ? new Float32Array(planePixels) : rawLum;
  const rawB = planes === 3 ? new Float32Array(planePixels) : rawLum;

  for (let y = 0; y < height; y += 1) {
    const srcY = height - 1 - y;
    const dstRow = y * width;
    const srcRow = srcY * width;
    for (let x = 0; x < width; x += 1) {
      const dIdx = dstRow + x;
      const sIdx = srcRow + x;
      if (planes === 3) {
        const r = readSample(sIdx);
        const g = readSample(planePixels + sIdx);
        const b = readSample(planePixels * 2 + sIdx);
        rawR[dIdx] = r;
        rawG[dIdx] = g;
        rawB[dIdx] = b;
        rawLum[dIdx] = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      } else {
        rawLum[dIdx] = readSample(sIdx);
      }
    }
  }

  // Robust MAD background + percentile range for linear-to-preview asinh screen stretch.
  const sampleStep = Math.max(1, Math.floor(planePixels / 12_000));
  const samples: number[] = [];
  for (let i = 0; i < planePixels; i += sampleStep) {
    samples.push(rawLum[i] ?? 0);
  }
  samples.sort((a, b) => a - b);
  const med = samples[samples.length >> 1] ?? 0;
  const p99 = samples[Math.min(samples.length - 1, Math.floor(samples.length * 0.995))] ?? med + 1;
  const devs = samples.map((v) => Math.abs(v - med)).sort((a, b) => a - b);
  const mad = (devs[devs.length >> 1] ?? 0) * 1.4826;
  const blackPt = Math.max(samples[0] ?? 0, med - Math.max(mad * 2.5, (p99 - med) * 0.02));
  const whitePt = Math.max(blackPt + 1e-6, p99);
  const invSpan = 1 / (whitePt - blackPt);

  const linearLum = new Float32Array(planePixels);
  const previewRgba = new Uint8ClampedArray(planePixels * 4);
  const stretch = (v: number): number => {
    const t = Math.max(0, (v - blackPt) * invSpan);
    return Math.round(255 * (Math.asinh(t * 24) / Math.asinh(24)));
  };

  const linearMax = Math.max(blackPt + 1e-6, samples[samples.length - 1] ?? whitePt);
  const linearScale = 255 / (linearMax - blackPt);

  for (let i = 0; i < planePixels; i += 1) {
    const lv = rawLum[i] ?? 0;
    linearLum[i] = Math.max(0, Math.min(255, (lv - blackPt) * linearScale));
    const off = i * 4;
    if (planes === 3) {
      previewRgba[off] = stretch(rawR[i] ?? 0);
      previewRgba[off + 1] = stretch(rawG[i] ?? 0);
      previewRgba[off + 2] = stretch(rawB[i] ?? 0);
    } else {
      const sv = stretch(lv);
      previewRgba[off] = sv;
      previewRgba[off + 1] = sv;
      previewRgba[off + 2] = sv;
    }
    previewRgba[off + 3] = 255;
  }

  const focalMm = parseFitsKeywordFloat(keywords, ["FOCALLEN"]);
  const pixelUm = parseFitsKeywordFloat(keywords, ["XPIXSZ", "PIXSIZE1"]);
  let estFovDeg: number | null = null;
  if (focalMm && focalMm > 1 && pixelUm && pixelUm > 0.2) {
    const sensorHmm = (height * pixelUm) / 1000;
    estFovDeg = 2 * Math.atan(sensorHmm / (2 * focalMm)) * (180 / Math.PI);
  }

  const dateMs = parseFitsDateMs(keywords["DATE-OBS"]);
  const lat = parseFitsKeywordFloat(keywords, ["SITELAT", "LAT-OBS"]);
  const lon = parseFitsKeywordFloat(keywords, ["SITELONG", "LONG-OBS"]);

  const exif: ExifPhotoMetadata = {
    focalLengthMm: focalMm,
    focalLength35mm: null,
    make: keywords["TELESCOP"] ?? null,
    model: keywords["INSTRUME"] ?? null,
    dateTimeMs: dateMs,
    dateTimeOffsetLabel: dateMs !== null ? "UTC" : null,
    hasExactUtcTime: dateMs !== null,
    latitudeDeg: lat,
    longitudeDeg: lon,
    orientation: 1,
    estimatedVerticalFovDeg: estFovDeg
  };

  return { width, height, linearLum, previewRgba, exif, keywords };
}
