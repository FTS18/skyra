import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  Group,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  ShaderMaterial,
  SRGBColorSpace,
  Texture
} from "three";
import {
  decodeNestedPixel,
  healpixFracToEqCartesian,
  queryVisibleHealpixTiles,
  type CartesianVec3
} from "@skyra/astro-core";
import { HIPS_FRAGMENT_SHADER, HIPS_VERTEX_SHADER } from "../shaders/hipsSurvey.ts";

interface CachedHipsTile {
  readonly key: string;
  readonly order: number;
  readonly ipix: number;
  readonly mesh: Mesh<BufferGeometry, ShaderMaterial>;
  readonly texture: Texture;
  lastUsedFrame: number;
}

export type HipsSurveyBand = "dss" | "halpha" | "nir" | "mellinger";

interface HipsSurveySpec {
  readonly baseUrl: string;
  readonly maxOrder: number;
  readonly wideFovCutoff: number;
}

const SURVEY_SPECS: Record<HipsSurveyBand, HipsSurveySpec> = {
  dss: { baseUrl: "https://alasky.cds.unistra.fr/DSS/DSSColor", maxOrder: 8, wideFovCutoff: 32 },
  halpha: { baseUrl: "https://alasky.cds.unistra.fr/FinkbeinerHalpha", maxOrder: 3, wideFovCutoff: 88 },
  nir: { baseUrl: "https://alasky.cds.unistra.fr/2MASS/Color", maxOrder: 8, wideFovCutoff: 38 },
  mellinger: { baseUrl: "https://alasky.cds.unistra.fr/MellingerRGB", maxOrder: 4, wideFovCutoff: 95 }
};

const HIPS_RADIUS = 104;
const TILE_GRID_SEGMENTS = 6;
const MAX_CONCURRENT_FETCHES = 8;
const MAX_CACHED_TILES = 120;
const COARSE_FALLBACK_ORDER = 3;
const TILE_FETCH_TIMEOUT_MS = 8000;

function tileCenterDot(order: number, ipix: number, lookEq: CartesianVec3): number {
  const nside = 1 << order;
  const { face, ix, iy } = decodeNestedPixel(order, ipix);
  const p = healpixFracToEqCartesian(face, (ix + 0.5) / nside, (iy + 0.5) / nside);
  return p.x * lookEq.x + p.y * lookEq.y + p.z * lookEq.z;
}

function selectHipsOrder(fovDeg: number): number {
  if (fovDeg > 22) return 3;
  if (fovDeg > 11) return 4;
  if (fovDeg > 5.5) return 5;
  if (fovDeg > 2.5) return 6;
  if (fovDeg > 1.0) return 7;
  return 8;
}

function buildHealpixQuadGeometry(order: number, ipix: number): BufferGeometry {
  const nside = 1 << order;
  const { face, ix, iy } = decodeNestedPixel(order, ipix);
  const seg = TILE_GRID_SEGMENTS;
  const stride = seg + 1;
  const positions = new Float32Array(stride * stride * 3);
  const uvs = new Float32Array(stride * stride * 2);
  const indices: number[] = [];

  for (let row = 0; row <= seg; row += 1) {
    const du = row / seg;
    for (let col = 0; col <= seg; col += 1) {
      const dv = col / seg;
      const p = healpixFracToEqCartesian(face, (ix + du) / nside, (iy + dv) / nside);
      const vIdx = row * stride + col;
      positions[vIdx * 3] = p.x * HIPS_RADIUS;
      positions[vIdx * 3 + 1] = p.y * HIPS_RADIUS;
      positions[vIdx * 3 + 2] = p.z * HIPS_RADIUS;

      // CDS HiPS JPEG columns align along HEALPix fy (dv) and rows along fx (du).
      uvs[vIdx * 2] = dv;
      uvs[vIdx * 2 + 1] = du;
    }
  }

  for (let row = 0; row < seg; row += 1) {
    for (let col = 0; col < seg; col += 1) {
      const a = row * stride + col;
      const b = a + 1;
      const c = (row + 1) * stride + col;
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  return geometry;
}

export class HipsSurveyLayer {
  public readonly group = new Group();
  private readonly tiles = new Map<string, CachedHipsTile>();
  private readonly failedKeys = new Set<string>();
  private readonly pendingControllers = new Map<string, AbortController>();
  private activeBand: HipsSurveyBand = "dss";
  private frameCounter = 0;
  private disposed = false;
  private lastOpacity = 1;
  private lastDaylightFade = 0;
  private lastBortleDimming = 0;
  private lastNightMode = false;
  private lastHorizonClip = false;

  public constructor() {
    this.group.renderOrder = -4;
  }

  public setBand(band: HipsSurveyBand): void {
    if (this.activeBand === band) return;
    this.activeBand = band;
    this.abortAllPending();
    for (const tile of this.tiles.values()) {
      this.disposeTile(tile);
    }
    this.tiles.clear();
    this.failedKeys.clear();
  }

  public update(
    fovDeg: number,
    aspect: number,
    lookEq: CartesianVec3,
    daylightFade: number,
    bortleDimming: number,
    nightMode: boolean,
    horizonClip = false
  ): void {
    if (this.disposed) return;
    this.frameCounter += 1;

    const spec = SURVEY_SPECS[this.activeBand];
    const surveyBlend = Math.max(0, Math.min(1, (spec.wideFovCutoff - fovDeg) / 14));
    this.lastOpacity = surveyBlend;
    this.lastDaylightFade = daylightFade;
    this.lastBortleDimming = bortleDimming;
    this.lastNightMode = nightMode;
    this.lastHorizonClip = horizonClip;
    if (surveyBlend <= 0.01 || daylightFade > 0.92) {
      this.group.visible = false;
      this.abortAllPending();
      return;
    }
    this.group.visible = true;

    const targetOrder = Math.min(spec.maxOrder, selectHipsOrder(fovDeg));
    const visibleIds = queryVisibleHealpixTiles(targetOrder, lookEq, fovDeg, aspect).sort(
      (a, b) => tileCenterDot(targetOrder, b, lookEq) - tileCenterDot(targetOrder, a, lookEq)
    );
    const visibleKeys = new Set<string>();
    const fallbackKeys = new Set<string>();
    const pendingRequests: [number, number][] = [];

    for (const ipix of visibleIds) {
      const key = `${String(targetOrder)}_${String(ipix)}`;
      visibleKeys.add(key);
      const cached = this.tiles.get(key);
      if (cached) {
        cached.lastUsedFrame = this.frameCounter;
        cached.mesh.visible = true;
        this.syncMaterial(cached.mesh.material, surveyBlend, daylightFade, bortleDimming, nightMode, horizonClip);
        continue;
      }

      pendingRequests.push([targetOrder, ipix]);

      if (targetOrder > COARSE_FALLBACK_ORDER) {
        const coarsePix = ipix >> (2 * (targetOrder - COARSE_FALLBACK_ORDER));
        const coarseKey = `${String(COARSE_FALLBACK_ORDER)}_${String(coarsePix)}`;
        fallbackKeys.add(coarseKey);
        if (!this.tiles.has(coarseKey)) {
          pendingRequests.push([COARSE_FALLBACK_ORDER, coarsePix]);
        }

        if (targetOrder > COARSE_FALLBACK_ORDER + 1) {
          const parentOrder = targetOrder - 1;
          const parentPix = Math.floor(ipix / 4);
          const parentKey = `${String(parentOrder)}_${String(parentPix)}`;
          fallbackKeys.add(parentKey);
          if (!this.tiles.has(parentKey)) {
            pendingRequests.push([parentOrder, parentPix]);
          }
        }
      }
    }

    // Cancel stale in-flight fetches outside the current viewport to keep panning responsive.
    for (const [key, controller] of this.pendingControllers.entries()) {
      if (!visibleKeys.has(key) && !fallbackKeys.has(key)) {
        controller.abort();
        this.pendingControllers.delete(key);
      }
    }

    for (const [reqOrder, reqPix] of pendingRequests) {
      if (this.pendingControllers.size >= MAX_CONCURRENT_FETCHES) break;
      this.requestTile(reqOrder, reqPix);
    }

    for (const [key, tile] of this.tiles.entries()) {
      if (visibleKeys.has(key)) continue;
      if (fallbackKeys.has(key)) {
        tile.lastUsedFrame = this.frameCounter;
        tile.mesh.visible = true;
        this.syncMaterial(tile.mesh.material, surveyBlend, daylightFade, bortleDimming, nightMode, horizonClip);
      } else {
        tile.mesh.visible = false;
      }
    }

    this.evictOldTiles();
  }

  public dispose(): void {
    this.disposed = true;
    this.abortAllPending();
    for (const tile of this.tiles.values()) {
      this.disposeTile(tile);
    }
    this.tiles.clear();
    this.failedKeys.clear();
  }

  private abortAllPending(): void {
    for (const controller of this.pendingControllers.values()) {
      controller.abort();
    }
    this.pendingControllers.clear();
  }

  private syncMaterial(
    material: ShaderMaterial,
    opacity: number,
    daylightFade: number,
    bortleDimming: number,
    nightMode: boolean,
    horizonClip: boolean
  ): void {
    if (material.uniforms["uOpacity"]) material.uniforms["uOpacity"].value = opacity;
    if (material.uniforms["uDaylightFade"]) material.uniforms["uDaylightFade"].value = daylightFade;
    if (material.uniforms["uBortleDimming"]) {
      material.uniforms["uBortleDimming"].value = bortleDimming;
    }
    if (material.uniforms["uNightMode"]) {
      material.uniforms["uNightMode"].value = nightMode ? 1 : 0;
    }
    if (material.uniforms["uHorizonClip"]) {
      material.uniforms["uHorizonClip"].value = horizonClip ? 1 : 0;
    }
  }

  private requestTile(order: number, ipix: number): void {
    const key = `${String(order)}_${String(ipix)}`;
    if (
      this.tiles.has(key) ||
      this.pendingControllers.has(key) ||
      this.failedKeys.has(key) ||
      this.pendingControllers.size >= MAX_CONCURRENT_FETCHES
    ) {
      return;
    }

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => {
      controller.abort();
    }, TILE_FETCH_TIMEOUT_MS);
    this.pendingControllers.set(key, controller);
    const bandSnapshot = this.activeBand;
    const dir = Math.floor(ipix / 10_000) * 10_000;
    const url = `${SURVEY_SPECS[bandSnapshot].baseUrl}/Norder${String(order)}/Dir${String(dir)}/Npix${String(ipix)}.jpg`;

    void fetch(url, { mode: "cors", signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error(`HiPS tile ${String(res.status)}`);
        const blob = await res.blob();
        return createImageBitmap(blob);
      })
      .then((bitmap) => {
        if (this.disposed || this.activeBand !== bandSnapshot || controller.signal.aborted) {
          bitmap.close();
          return;
        }
        const texture = new Texture(bitmap);
        texture.flipY = false;
        texture.colorSpace = SRGBColorSpace;
        texture.generateMipmaps = true;
        texture.minFilter = LinearMipmapLinearFilter;
        texture.magFilter = LinearFilter;
        texture.anisotropy = 4;
        texture.needsUpdate = true;

        const geometry = buildHealpixQuadGeometry(order, ipix);
        const material = new ShaderMaterial({
          vertexShader: HIPS_VERTEX_SHADER,
          fragmentShader: HIPS_FRAGMENT_SHADER,
          side: DoubleSide,
          transparent: true,
          depthWrite: false,
          blending: AdditiveBlending,
          uniforms: {
            uMap: { value: texture },
            uOpacity: { value: this.lastOpacity },
            uDaylightFade: { value: this.lastDaylightFade },
            uBortleDimming: { value: this.lastBortleDimming },
            uNightMode: { value: this.lastNightMode ? 1 : 0 },
            uHorizonClip: { value: this.lastHorizonClip ? 1 : 0 }
          }
        });

        const mesh = new Mesh(geometry, material);
        mesh.frustumCulled = false;
        this.group.add(mesh);
        this.tiles.set(key, {
          key,
          order,
          ipix,
          mesh,
          texture,
          lastUsedFrame: this.frameCounter
        });
      })
      .catch(() => {
        // Do not blacklist tiles aborted because the camera panned away or switched bands.
        if (!controller.signal.aborted) {
          this.failedKeys.add(key);
        }
      })
      .finally(() => {
        window.clearTimeout(timeoutId);
        if (this.pendingControllers.get(key) === controller) {
          this.pendingControllers.delete(key);
        }
      });
  }

  private evictOldTiles(): void {
    if (this.tiles.size <= MAX_CACHED_TILES) return;
    const sorted = [...this.tiles.values()].sort((a, b) => a.lastUsedFrame - b.lastUsedFrame);
    const surplus = this.tiles.size - MAX_CACHED_TILES;
    for (let i = 0; i < surplus; i += 1) {
      const candidate = sorted[i];
      if (!candidate || candidate.mesh.visible) continue;
      this.tiles.delete(candidate.key);
      this.disposeTile(candidate);
    }
  }

  private disposeTile(tile: CachedHipsTile): void {
    this.group.remove(tile.mesh);
    tile.mesh.geometry.dispose();
    tile.mesh.material.dispose();
    tile.texture.dispose();
  }
}
