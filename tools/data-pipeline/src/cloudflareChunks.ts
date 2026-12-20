import { createHash } from "node:crypto";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";

export const CLOUDFLARE_MAX_FILE_BYTES = 25 * 1024 * 1024;
export const CLOUDFLARE_SAFE_CHUNK_BYTES = 16 * 1024 * 1024;

export interface BinaryChunkPart {
  readonly filename: string;
  readonly byteSize: number;
  readonly sha256: string;
}

export interface BinaryChunksManifest {
  readonly version: number;
  readonly filename: string;
  readonly byteSize: number;
  readonly sha256: string;
  readonly parts: readonly BinaryChunkPart[];
}

/**
 * Splits a binary file into <= 16 MiB part files inside `destDir` using streaming reads,
 * writing a `.chunks.json` manifest alongside them and returning full integrity hashes.
 */
export function splitBinaryFileToChunks(
  srcPath: string,
  destDir: string,
  chunkBytes: number = CLOUDFLARE_SAFE_CHUNK_BYTES
): BinaryChunksManifest {
  if (chunkBytes <= 0 || chunkBytes >= CLOUDFLARE_MAX_FILE_BYTES) {
    throw new Error(`Invalid chunk size ${String(chunkBytes)}; must be strictly below ${String(CLOUDFLARE_MAX_FILE_BYTES)} bytes.`);
  }
  const baseName = path.basename(srcPath);
  const totalBytes = statSync(srcPath).size;
  mkdirSync(destDir, { recursive: true });

  const fullHasher = createHash("sha256");
  const parts: BinaryChunkPart[] = [];
  const ioBuf = Buffer.allocUnsafe(Math.min(chunkBytes, 4 * 1024 * 1024));
  const fd = openSync(srcPath, "r");

  try {
    let offset = 0;
    let partIndex = 0;
    while (offset < totalBytes) {
      const targetPartSize = Math.min(chunkBytes, totalBytes - offset);
      const partName = `${baseName}.part${String(partIndex)}`;
      const partPath = path.join(destDir, partName);
      const partHasher = createHash("sha256");
      const partSlices: Buffer[] = [];
      let partWritten = 0;

      while (partWritten < targetPartSize) {
        const toRead = Math.min(ioBuf.length, targetPartSize - partWritten);
        const bytesRead = readSync(fd, ioBuf, 0, toRead, offset);
        if (bytesRead <= 0) break;
        const slice = Buffer.from(ioBuf.subarray(0, bytesRead));
        partHasher.update(slice);
        fullHasher.update(slice);
        partSlices.push(slice);
        partWritten += bytesRead;
        offset += bytesRead;
      }

      writeFileSync(partPath, Buffer.concat(partSlices, partWritten));
      parts.push({
        filename: partName,
        byteSize: partWritten,
        sha256: partHasher.digest("hex")
      });
      partIndex += 1;
    }
  } finally {
    closeSync(fd);
  }

  const manifest: BinaryChunksManifest = {
    version: 1,
    filename: baseName,
    byteSize: totalBytes,
    sha256: fullHasher.digest("hex"),
    parts
  };
  writeFileSync(path.join(destDir, `${baseName}.chunks.json`), JSON.stringify(manifest, null, 2) + "\n");
  return manifest;
}

/**
 * Reassembles a binary file in Node from its raw `.bin` or `.bin.chunks.json` + `.part*` siblings.
 */
export function readChunkedBinarySync(binPath: string): ArrayBuffer {
  const toArrayBuffer = (buf: Buffer): ArrayBuffer => {
    if (buf.buffer instanceof ArrayBuffer) {
      return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    }
    const copy = new Uint8Array(buf.byteLength);
    copy.set(buf);
    return copy.buffer;
  };
  if (existsSync(binPath)) {
    return toArrayBuffer(readFileSync(binPath));
  }
  const manifestPath = `${binPath}.chunks.json`;
  if (!existsSync(manifestPath)) {
    throw new Error(`Missing binary index or chunk manifest: ${binPath}`);
  }
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as BinaryChunksManifest;
  const dir = path.dirname(binPath);
  const partBuffers = manifest.parts.map((part) => readFileSync(path.join(dir, part.filename)));
  const merged = Buffer.concat(partBuffers);
  if (manifest.byteSize > 0 && merged.byteLength !== manifest.byteSize) {
    throw new Error(`Chunked binary size mismatch for ${binPath}`);
  }
  return toArrayBuffer(merged);
}

/**
 * Ensures an output binary file in a Cloudflare Pages public directory stays below 25 MiB
 * by chunking it in-place when above the safe threshold and removing the oversized monolithic file.
 */
export function ensureCloudflareSafePublicBinary(binPath: string, chunkBytes: number = CLOUDFLARE_SAFE_CHUNK_BYTES): boolean {
  const size = statSync(binPath).size;
  if (size < 24 * 1024 * 1024) {
    return false;
  }
  const dir = path.dirname(binPath);
  splitBinaryFileToChunks(binPath, dir, chunkBytes);
  unlinkSync(binPath);
  return true;
}
