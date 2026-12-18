import {
  computeSpatialBucketKey,
  decodeStarCatalog,
  queryVisibleBucketKeys,
  unitCartesianToRaDec,
  type CartesianVec3
} from "@skyra/astro-core";
import type {
  PickedStarResult,
  WorkerRequest,
  WorkerResponse
} from "./workerProtocol.ts";

interface WorkerScope {
  postMessage: (message: WorkerResponse, transfer?: Transferable[]) => void;
  addEventListener: (
    type: "message",
    listener: (event: MessageEvent<WorkerRequest>) => void
  ) => void;
}

const SKY_SPHERE_RADIUS = 100;
const MAX_WORKER_TILES = 48;

const scope = globalThis as unknown as WorkerScope;
const baseSpatialIndex = new Map<string, PickedStarResult[]>();
const tileSpatialIndexes = new Map<string, Map<string, PickedStarResult[]>>();

function addStarsToIndex(
  targetIndex: Map<string, PickedStarResult[]>,
  count: number,
  positions: Float32Array,
  magnitudes: Float32Array,
  bvColors: Float32Array,
  ids: Uint32Array
): void {
  for (let i = 0; i < count; i += 1) {
    const base = i * 3;
    const x = positions[base] ?? 0;
    const y = positions[base + 1] ?? 0;
    const z = positions[base + 2] ?? 0;
    const unitPosition: CartesianVec3 = { x, y, z };
    const { raHours, decDeg } = unitCartesianToRaDec(unitPosition);
    const key = computeSpatialBucketKey(raHours, decDeg);

    let bucket = targetIndex.get(key);
    if (!bucket) {
      bucket = [];
      targetIndex.set(key, bucket);
    }

    bucket.push({
      id: ids[i] ?? 0,
      raHours,
      decDeg,
      magnitude: magnitudes[i] ?? 6,
      bvColor: bvColors[i] ?? 0.45,
      unitPosition
    });
  }
}

async function handleLoadTile(key: string, url: string): Promise<void> {
  try {
    const res = await fetch(url);
    if (!res.ok) {
      scope.postMessage({ type: "TILE_FAILED", key });
      return;
    }
    const buffer = await res.arrayBuffer();
    const decoded = decodeStarCatalog(buffer);

    const existingTileIndex = tileSpatialIndexes.get(key);
    if (existingTileIndex) {
      tileSpatialIndexes.delete(key);
      tileSpatialIndexes.set(key, existingTileIndex);
    } else {
      const tileIndex = new Map<string, PickedStarResult[]>();
      addStarsToIndex(
        tileIndex,
        decoded.count,
        decoded.positions,
        decoded.magnitudes,
        decoded.bvColors,
        decoded.ids
      );
      tileSpatialIndexes.set(key, tileIndex);
      while (tileSpatialIndexes.size > MAX_WORKER_TILES) {
        const oldestKey = tileSpatialIndexes.keys().next().value;
        if (oldestKey === undefined) break;
        tileSpatialIndexes.delete(oldestKey);
      }
    }

    // Pre-scale positions in worker before transfer so the main thread never allocates/loops.
    for (let i = 0; i < decoded.positions.length; i += 1) {
      decoded.positions[i] = (decoded.positions[i] ?? 0) * SKY_SPHERE_RADIUS;
    }

    scope.postMessage(
      {
        type: "TILE_LOADED",
        key,
        count: decoded.count,
        positions: decoded.positions,
        velocities: decoded.velocities,
        magnitudes: decoded.magnitudes,
        bvColors: decoded.bvColors
      },
      [
        decoded.positions.buffer,
        decoded.velocities.buffer,
        decoded.magnitudes.buffer,
        decoded.bvColors.buffer
      ]
    );
  } catch {
    scope.postMessage({ type: "TILE_FAILED", key });
  }
}

function handlePickCone(
  requestId: number,
  rayEq: CartesianVec3,
  coneDeg: number,
  maxMagnitude: number
): void {
  const cosThreshold = Math.cos((coneDeg * Math.PI) / 180);
  const bucketKeys = queryVisibleBucketKeys(rayEq, coneDeg);

  let bestStar: PickedStarResult | null = null;
  let bestScore = Number.POSITIVE_INFINITY;

  const inspectBucket = (bucket: readonly PickedStarResult[] | undefined) => {
    if (!bucket) return;
    for (const star of bucket) {
      if (star.magnitude > maxMagnitude) continue;
      const dot =
        star.unitPosition.x * rayEq.x +
        star.unitPosition.y * rayEq.y +
        star.unitPosition.z * rayEq.z;
      if (dot < cosThreshold) continue;

      const angleDeg = Math.acos(Math.min(1, dot)) * (180 / Math.PI);
      const score = angleDeg + Math.max(0, star.magnitude + 1.5) * (coneDeg * 0.11);
      if (score < bestScore) {
        bestScore = score;
        bestStar = star;
      }
    }
  };

  for (const key of bucketKeys) {
    inspectBucket(baseSpatialIndex.get(key));
    for (const tileIndex of tileSpatialIndexes.values()) {
      inspectBucket(tileIndex.get(key));
    }
  }

  scope.postMessage({ type: "PICK_RESULT", requestId, star: bestStar });
}

scope.addEventListener("message", (event) => {
  const msg = event.data;
  if (msg.type === "INDEX_BASE") {
    baseSpatialIndex.clear();
    tileSpatialIndexes.clear();
    addStarsToIndex(
      baseSpatialIndex,
      msg.ids.length,
      msg.positions,
      msg.magnitudes,
      msg.bvColors,
      msg.ids
    );
    return;
  }

  if (msg.type === "LOAD_TILE") {
    void handleLoadTile(msg.key, msg.url);
    return;
  }

  handlePickCone(msg.requestId, msg.rayEq, msg.coneDeg, msg.maxMagnitude);
});
