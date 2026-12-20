import { isFitsBuffer } from "./fitsReader.ts";
import { formatFitsWcsHeader } from "./wcsExport.ts";
import type { PlateSolveSolution } from "./types.ts";

const FITS_BLOCK_BYTES = 2880;
const FITS_CARD_BYTES = 80;

const OVERRIDABLE_WCS_KEYS = new Set<string>([
  "WCSAXES",
  "CTYPE1",
  "CTYPE2",
  "EQUINOX",
  "LONPOLE",
  "CRVAL1",
  "CRVAL2",
  "CRPIX1",
  "CRPIX2",
  "CD1_1",
  "CD1_2",
  "CD2_1",
  "CD2_2",
  "CDELT1",
  "CDELT2",
  "CROTA1",
  "CROTA2",
  "IMAGEW",
  "IMAGEH",
  "A_ORDER",
  "B_ORDER",
  "AP_ORDER",
  "BP_ORDER",
  "A_2_0",
  "A_1_1",
  "A_0_2",
  "A_3_0",
  "A_2_1",
  "A_1_2",
  "A_0_3",
  "B_2_0",
  "B_1_1",
  "B_0_2",
  "B_3_0",
  "B_2_1",
  "B_1_2",
  "B_0_3",
  "AP_2_0",
  "AP_1_1",
  "AP_0_2",
  "BP_2_0",
  "BP_1_1",
  "BP_0_2"
]);

function readCardAscii(bytes: Uint8Array, offset: number): string {
  let out = "";
  for (let i = 0; i < FITS_CARD_BYTES; i += 1) {
    out += String.fromCharCode(bytes[offset + i] ?? 32);
  }
  return out;
}

/**
 * Injects solved WCS / TAN-SIP header cards into a single-HDU FITS ArrayBuffer,
 * replacing stale WCS keywords and preserving 2880-byte block alignment and raw pixels.
 */
export function patchFitsBufferWithWcs(
  originalBuffer: ArrayBuffer,
  solution: PlateSolveSolution,
  photoName = "skyra-photo"
): ArrayBuffer {
  if (!isFitsBuffer(originalBuffer)) {
    throw new Error("Source buffer is not a valid FITS file.");
  }
  const srcBytes = new Uint8Array(originalBuffer);
  const keptCards: string[] = [];
  let headerEndOffset = 0;
  let foundEnd = false;

  while (headerEndOffset + FITS_BLOCK_BYTES <= srcBytes.length && !foundEnd) {
    for (let card = 0; card < FITS_BLOCK_BYTES; card += FITS_CARD_BYTES) {
      const line = readCardAscii(srcBytes, headerEndOffset + card);
      const key = line.slice(0, 8).trim().toUpperCase();
      if (key === "END") {
        foundEnd = true;
        break;
      }
      if (!OVERRIDABLE_WCS_KEYS.has(key)) {
        keptCards.push(line);
      }
    }
    headerEndOffset += FITS_BLOCK_BYTES;
  }

  if (!foundEnd) {
    throw new Error("Corrupted FITS file: missing END card.");
  }

  const wcsCards = formatFitsWcsHeader(solution, photoName)
    .split("\n")
    .filter((line) => line.slice(0, 8).trim().toUpperCase() !== "END")
    .map((line) => line.slice(0, FITS_CARD_BYTES).padEnd(FITS_CARD_BYTES, " "));

  const allCards = [...keptCards, ...wcsCards, "END".padEnd(FITS_CARD_BYTES, " ")];
  const rawHeaderBytes = allCards.length * FITS_CARD_BYTES;
  const alignedHeaderBytes = Math.ceil(rawHeaderBytes / FITS_BLOCK_BYTES) * FITS_BLOCK_BYTES;
  const payload = srcBytes.subarray(headerEndOffset);
  const outBytes = new Uint8Array(alignedHeaderBytes + payload.length);
  outBytes.fill(0x20, 0, alignedHeaderBytes);

  for (let i = 0; i < allCards.length; i += 1) {
    const card = allCards[i] ?? "";
    const base = i * FITS_CARD_BYTES;
    for (let j = 0; j < FITS_CARD_BYTES; j += 1) {
      outBytes[base + j] = card.charCodeAt(j) & 0x7f;
    }
  }
  outBytes.set(payload, alignedHeaderBytes);
  return outBytes.buffer;
}
