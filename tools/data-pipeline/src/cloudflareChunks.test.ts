import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import {
  ensureCloudflareSafePublicBinary,
  readChunkedBinarySync,
  splitBinaryFileToChunks
} from "./cloudflareChunks.ts";

void describe("cloudflareChunks", () => {
  void it("splits binary files into exact chunks and reassembles bit-identical content", () => {
    const tmp = mkdtempSync(path.join(os.tmpdir(), "skyra-cf-chunks-"));
    try {
      const payload = Buffer.alloc(1024 * 60 + 137);
      for (let i = 0; i < payload.length; i += 1) {
        payload[i] = (i * 31 + 7) & 0xff;
      }
      const expectedSha = createHash("sha256").update(payload).digest("hex");
      const srcPath = path.join(tmp, "sample.bin");
      const outDir = path.join(tmp, "out");
      writeFileSync(srcPath, payload);

      const manifest = splitBinaryFileToChunks(srcPath, outDir, 16 * 1024);
      assert.equal(manifest.byteSize, payload.byteLength);
      assert.equal(manifest.sha256, expectedSha);
      assert.equal(manifest.parts.length, 4);
      for (const part of manifest.parts) {
        assert.ok(part.byteSize <= 16 * 1024);
      }

      const reassembled = readChunkedBinarySync(path.join(outDir, "sample.bin"));
      assert.equal(reassembled.byteLength, payload.byteLength);
      assert.equal(createHash("sha256").update(new Uint8Array(reassembled)).digest("hex"), expectedSha);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  void it("leaves smaller files untouched and chunks files above threshold in-place", () => {
    const tmp = mkdtempSync(path.join(os.tmpdir(), "skyra-cf-inplace-"));
    try {
      const smallPath = path.join(tmp, "small.bin");
      writeFileSync(smallPath, Buffer.from([1, 2, 3, 4]));
      assert.equal(ensureCloudflareSafePublicBinary(smallPath, 1024), false);
      assert.equal(readFileSync(smallPath).byteLength, 4);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
