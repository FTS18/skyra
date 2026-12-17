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
const MAX_CACHED_TILES = 96;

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
  private readonly pendingKeys = new Set<string>();
  private activeBand: HipsSurveyBand = "dss";
  private activeFetches = 0;
  private frameCounter = 0;
  private disposed = false;

  public constructor() {
    this.group.renderOrder = -4;
  }

  public setBand(band: HipsSurveyBand): void {
    if (this.activeBand === band) return;
    this.activeBand = band;
    for (const tile of this.tiles.values()) {
      this.disposeTile(tile);
    }
    this.tiles.clear();
    this.pendingKeys.clear();
    this.failedKeys.clear();
  }

  public update(
    fovDeg: number,
    aspect: number,
    lookEq: CartesianVec3,
    daylightFade: number,
    bortleDimming: number,
    nightMode: boolean
  ): void {
    if (this.disposed) return;
    this.frameCounter += 1;

    const spec = SURVEY_SPECS[this.activeBand];
    const surveyBlend = Math.max(0, Math.min(1, (spec.wideFovCutoff - fovDeg) / 14));
    if (surveyBlend <= 0.01 || daylightFade > 0.92) {
      this.group.visible = false;
      return;
    }
    this.group.visible = true;

    const targetOrder = Math.min(spec.maxOrder, selectHipsOrder(fovDeg));
    const visibleIds = queryVisibleHealpixTiles(targetOrder, lookEq, fovDeg, aspect);
    const visibleKeys = new Set<string>();
    const fallbackParentKeys = new Set<string>();

    for (const ipix of visibleIds) {
      const key = `${String(targetOrder)}_${String(ipix)}`;
      visibleKeys.add(key);
      const cached = this.tiles.get(key);
      if (cached) {
        cached.lastUsedFrame = this.frameCounter;
        cached.mesh.visible = true;
        this.syncMaterial(cached.mesh.material, surveyBlend, daylightFade, bortleDimming, nightMode);
      } else {
        this.requestTile(targetOrder, ipix);
        if (targetOrder > 3) {
          const parentPix = Math.floor(ipix / 4);
          const parentKey = `${String(targetOrder - 1)}_${String(parentPix)}`;
          fallbackParentKeys.add(parentKey);
          if (!this.tiles.has(parentKey)) {
            this.requestTile(targetOrder - 1, parentPix);
          }
        }
      }
    }

    for (const [key, tile] of this.tiles.entries()) {
      if (visibleKeys.has(key)) continue;
      if (fallbackParentKeys.has(key)) {
        tile.lastUsedFrame = this.frameCounter;
        tile.mesh.visible = true;
        this.syncMaterial(tile.mesh.material, surveyBlend, daylightFade, bortleDimming, nightMode);
      } else {
        tile.mesh.visible = false;
      }
    }

    this.evictOldTiles();
  }

  public dispose(): void {
    this.disposed = true;
    for (const tile of this.tiles.values()) {
      this.disposeTile(tile);
    }
    this.tiles.clear();
    this.pendingKeys.clear();
    this.failedKeys.clear();
  }

  private syncMaterial(
    material: ShaderMaterial,
    opacity: number,
    daylightFade: number,
    bortleDimming: number,
    nightMode: boolean
  ): void {
    if (material.uniforms["uOpacity"]) material.uniforms["uOpacity"].value = opacity;
    if (material.uniforms["uDaylightFade"]) material.uniforms["uDaylightFade"].value = daylightFade;
    if (material.uniforms["uBortleDimming"]) {
      material.uniforms["uBortleDimming"].value = bortleDimming;
    }
    if (material.uniforms["uNightMode"]) {
      material.uniforms["uNightMode"].value = nightMode ? 1 : 0;
    }
  }

  private requestTile(order: number, ipix: number): void {
    const key = `${String(order)}_${String(ipix)}`;
    if (
      this.tiles.has(key) ||
      this.pendingKeys.has(key) ||
      this.failedKeys.has(key) ||
      this.activeFetches >= MAX_CONCURRENT_FETCHES
    ) {
      return;
    }

    this.pendingKeys.add(key);
    this.activeFetches += 1;
    const bandSnapshot = this.activeBand;
    const dir = Math.floor(ipix / 10_000) * 10_000;
    const url = `${SURVEY_SPECS[bandSnapshot].baseUrl}/Norder${String(order)}/Dir${String(dir)}/Npix${String(ipix)}.jpg`;

    void fetch(url, { mode: "cors", signal: AbortSignal.timeout(8000) })
      .then(async (res) => {
        if (!res.ok) throw new Error(`HiPS tile ${String(res.status)}`);
        const blob = await res.blob();
        return createImageBitmap(blob);
      })
      .then((bitmap) => {
        if (this.disposed || this.activeBand !== bandSnapshot) {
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
            uOpacity: { value: 1 },
            uDaylightFade: { value: 0 },
            uBortleDimming: { value: 0 },
            uNightMode: { value: 0 }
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
        this.failedKeys.add(key);
      })
      .finally(() => {
        this.pendingKeys.delete(key);
        this.activeFetches = Math.max(0, this.activeFetches - 1);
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
