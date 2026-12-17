export const CATALOG_MAGIC = 0x534b5952;
export const CATALOG_VERSION = 1;
export const CATALOG_HEADER_BYTES = 16;
export const STAR_RECORD_STRIDE_BYTES = 24;

export interface StarRecord {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly magnitude: number;
  readonly bvColor: number;
}

export interface DecodedStarCatalog {
  readonly count: number;
  readonly positions: Float32Array;
  readonly magnitudes: Float32Array;
  readonly bvColors: Float32Array;
  readonly ids: Uint32Array;
}

export function encodeStarCatalog(stars: readonly StarRecord[]): ArrayBuffer {
  const count = stars.length;
  const buffer = new ArrayBuffer(
    CATALOG_HEADER_BYTES + count * STAR_RECORD_STRIDE_BYTES
  );
  const view = new DataView(buffer);

  view.setUint32(0, CATALOG_MAGIC, true);
  view.setUint32(4, CATALOG_VERSION, true);
  view.setUint32(8, count, true);
  view.setUint32(12, STAR_RECORD_STRIDE_BYTES, true);

  let offset = CATALOG_HEADER_BYTES;
  for (let i = 0; i < count; i += 1) {
    const star = stars[i];
    if (!star) continue;
    view.setFloat32(offset, star.x, true);
    view.setFloat32(offset + 4, star.y, true);
    view.setFloat32(offset + 8, star.z, true);
    view.setFloat32(offset + 12, star.magnitude, true);
    view.setFloat32(offset + 16, star.bvColor, true);
    view.setUint32(offset + 20, star.id, true);
    offset += STAR_RECORD_STRIDE_BYTES;
  }

  return buffer;
}

export function decodeStarCatalog(buffer: ArrayBuffer): DecodedStarCatalog {
  if (buffer.byteLength < CATALOG_HEADER_BYTES) {
    throw new Error("Invalid star catalog buffer: smaller than header");
  }

  const view = new DataView(buffer);
  const magic = view.getUint32(0, true);
  if (magic !== CATALOG_MAGIC) {
    throw new Error(`Invalid star catalog magic: 0x${magic.toString(16)}`);
  }

  const version = view.getUint32(4, true);
  if (version !== CATALOG_VERSION) {
    throw new Error(`Unsupported star catalog version: ${String(version)}`);
  }

  const count = view.getUint32(8, true);
  const stride = view.getUint32(12, true);
  const expectedBytes = CATALOG_HEADER_BYTES + count * stride;
  if (stride !== STAR_RECORD_STRIDE_BYTES || buffer.byteLength < expectedBytes) {
    throw new Error("Corrupted star catalog dimensions");
  }

  const positions = new Float32Array(count * 3);
  const magnitudes = new Float32Array(count);
  const bvColors = new Float32Array(count);
  const ids = new Uint32Array(count);

  let offset = CATALOG_HEADER_BYTES;
  for (let i = 0; i < count; i += 1) {
    const posBase = i * 3;
    positions[posBase] = view.getFloat32(offset, true);
    positions[posBase + 1] = view.getFloat32(offset + 4, true);
    positions[posBase + 2] = view.getFloat32(offset + 8, true);
    magnitudes[i] = view.getFloat32(offset + 12, true);
    bvColors[i] = view.getFloat32(offset + 16, true);
    ids[i] = view.getUint32(offset + 20, true);
    offset += stride;
  }

  return { count, positions, magnitudes, bvColors, ids };
}
