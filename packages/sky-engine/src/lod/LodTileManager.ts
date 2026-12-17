import {
  BufferAttribute,
  BufferGeometry,
  Group,
  Points,
  type ShaderMaterial
} from "three";
import { queryVisibleBucketKeys, type CartesianVec3 } from "@skyra/astro-core";
import type {
  CatalogWorkerClient,
  TilePayload
} from "../workers/CatalogWorkerClient.ts";

const LOD_ACTIVATION_FOV_DEG = 34;
const SKY_SPHERE_RADIUS = 100;
const MAX_ACTIVE_TILES = 36;
const MAX_IN_FLIGHT = 4;

export class LodTileManager {
  public readonly group = new Group();

  private readonly cachedTiles = new Map<string, Points<BufferGeometry, ShaderMaterial>>();
  private readonly inFlight = new Set<string>();
  private readonly missingTiles = new Set<string>();
  private sharedMaterial: ShaderMaterial | null = null;
  private tileStarCount = 0;
  private lastQueryKey = "";

  public setSharedMaterial(material: ShaderMaterial | null): void {
    this.sharedMaterial = material;
    for (const points of this.cachedTiles.values()) {
      if (material) points.material = material;
    }
  }

  public update(
    fovDeg: number,
    cameraEqDir: CartesianVec3,
    worker: CatalogWorkerClient,
    tileBaseUrl: string
  ): void {
    const shouldShow = fovDeg < LOD_ACTIVATION_FOV_DEG && this.sharedMaterial !== null;
    this.group.visible = shouldShow;
    if (!shouldShow) return;

    const bucketHint = [
      Math.round(cameraEqDir.x * 10),
      Math.round(cameraEqDir.y * 10),
      Math.round(cameraEqDir.z * 10),
      Math.round(fovDeg)
    ].join("_");
    if (bucketHint === this.lastQueryKey) return;
    this.lastQueryKey = bucketHint;

    const visibleKeys = queryVisibleBucketKeys(cameraEqDir, Math.min(28, fovDeg * 0.85));
    for (const key of visibleKeys) {
      const existing = this.cachedTiles.get(key);
      if (existing) {
        this.cachedTiles.delete(key);
        this.cachedTiles.set(key, existing);
        continue;
      }
      if (this.missingTiles.has(key) || this.inFlight.has(key)) continue;
      if (this.inFlight.size >= MAX_IN_FLIGHT) break;

      this.inFlight.add(key);
      worker.loadTile(key, `${tileBaseUrl}/${key}.bin`);
    }
  }

  public handleTileLoaded(tile: TilePayload): void {
    this.inFlight.delete(tile.key);
    if (!this.sharedMaterial || this.cachedTiles.has(tile.key) || tile.count === 0) {
      return;
    }

    const scaled = new Float32Array(tile.positions.length);
    for (let i = 0; i < tile.positions.length; i += 1) {
      scaled[i] = (tile.positions[i] ?? 0) * SKY_SPHERE_RADIUS;
    }

    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(scaled, 3));
    geometry.setAttribute("aVelocity", new BufferAttribute(tile.velocities, 3));
    geometry.setAttribute("aMagnitude", new BufferAttribute(tile.magnitudes, 1));
    geometry.setAttribute("aBvColor", new BufferAttribute(tile.bvColors, 1));

    const points = new Points(geometry, this.sharedMaterial);
    this.cachedTiles.set(tile.key, points);
    this.tileStarCount += tile.count;
    this.group.add(points);
    this.evictIfNeeded();
  }

  public handleTileFailed(key: string): void {
    this.inFlight.delete(key);
    this.missingTiles.add(key);
  }

  public getLoadedStarCount(): number {
    return this.group.visible ? this.tileStarCount : 0;
  }

  public dispose(): void {
    for (const points of this.cachedTiles.values()) {
      points.geometry.dispose();
    }
    this.cachedTiles.clear();
    this.inFlight.clear();
    this.missingTiles.clear();
    this.tileStarCount = 0;
  }

  private evictIfNeeded(): void {
    while (this.cachedTiles.size > MAX_ACTIVE_TILES) {
      const oldest = this.cachedTiles.entries().next();
      if (oldest.done) break;
      const [oldestKey, points] = oldest.value;
      const count = points.geometry.getAttribute("aMagnitude").count;
      this.group.remove(points);
      points.geometry.dispose();
      this.cachedTiles.delete(oldestKey);
      this.tileStarCount = Math.max(0, this.tileStarCount - count);
    }
  }
}
