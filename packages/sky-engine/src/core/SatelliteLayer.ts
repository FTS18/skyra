import {
  BufferAttribute,
  BufferGeometry,
  DynamicDrawUsage,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Line,
  LineBasicMaterial,
  Mesh,
  ShaderMaterial
} from "three";
import type { CartesianVec3 } from "@skyra/astro-core";
import {
  SATELLITE_FRAGMENT_SHADER,
  SATELLITE_VERTEX_SHADER
} from "../shaders/satelliteField.ts";

const MAX_INSTANCED_SATELLITES = 4096;
const PASS_TRACK_RADIUS = 97.6;

function createDiamondGeometry(): InstancedBufferGeometry {
  const geo = new InstancedBufferGeometry();
  const vertices = new Float32Array([
    0, 0.65, 0,
    0.55, 0, 0,
    0, -0.65, 0,
    -0.55, 0, 0
  ]);
  const indices = [0, 1, 2, 0, 2, 3];
  geo.setAttribute("position", new BufferAttribute(vertices, 3));
  geo.setIndex(indices);
  return geo;
}

export class SatelliteLayer {
  public readonly group = new Group();
  private readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  private readonly offsetAttr: InstancedBufferAttribute;
  private readonly categoryAttr: InstancedBufferAttribute;
  private readonly material: ShaderMaterial;

  private trackLine: Line<BufferGeometry, LineBasicMaterial> | null = null;
  private trackMaterial: LineBasicMaterial;
  private trackVisible = true;

  public constructor() {
    const geometry = createDiamondGeometry();
    const offsets = new Float32Array(MAX_INSTANCED_SATELLITES * 3);
    const categories = new Float32Array(MAX_INSTANCED_SATELLITES);

    this.offsetAttr = new InstancedBufferAttribute(offsets, 3);
    this.offsetAttr.setUsage(DynamicDrawUsage);
    this.categoryAttr = new InstancedBufferAttribute(categories, 1);
    this.categoryAttr.setUsage(DynamicDrawUsage);

    geometry.setAttribute("aOffset", this.offsetAttr);
    geometry.setAttribute("aCategory", this.categoryAttr);
    geometry.instanceCount = 0;

    this.material = new ShaderMaterial({
      vertexShader: SATELLITE_VERTEX_SHADER,
      fragmentShader: SATELLITE_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      uniforms: {
        uFovDeg: { value: 70 },
        uDaylightFade: { value: 0 },
        uNightMode: { value: 0 }
      }
    });

    this.mesh = new Mesh(geometry, this.material);
    this.mesh.frustumCulled = false;
    this.group.add(this.mesh);

    this.trackMaterial = new LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.86,
      depthWrite: false
    });
    this.group.renderOrder = 3;
  }

  public updateSwarm(
    visibleCount: number,
    positions: Float32Array,
    categories: Float32Array
  ): void {
    const clamped = Math.min(visibleCount, MAX_INSTANCED_SATELLITES);
    const targetOffsets = this.offsetAttr.array as Float32Array;
    const targetCats = this.categoryAttr.array as Float32Array;

    targetOffsets.set(positions.subarray(0, clamped * 3));
    targetCats.set(categories.subarray(0, clamped));

    this.offsetAttr.needsUpdate = true;
    this.categoryAttr.needsUpdate = true;
    this.mesh.geometry.instanceCount = clamped;
  }

  public setOrbitalTrack(
    points: readonly CartesianVec3[],
    sunlitFlags: readonly boolean[] = [],
    nightMode = false
  ): void {
    if (this.trackLine) {
      this.group.remove(this.trackLine);
      this.trackLine.geometry.dispose();
      this.trackLine = null;
    }
    if (points.length < 2) return;

    const coords = new Float32Array(points.length * 3);
    const colors = new Float32Array(points.length * 3);
    const litRgb = nightMode ? [0.96, 0.28, 0.28] : [0.22, 0.87, 0.65];
    const shadowRgb = nightMode ? [0.32, 0.06, 0.06] : [0.34, 0.42, 0.54];

    for (let i = 0; i < points.length; i += 1) {
      const pt = points[i];
      if (!pt) continue;
      coords[i * 3] = pt.x * PASS_TRACK_RADIUS;
      coords[i * 3 + 1] = pt.y * PASS_TRACK_RADIUS;
      coords[i * 3 + 2] = pt.z * PASS_TRACK_RADIUS;
      const lit = sunlitFlags[i] ?? true;
      const rgb = lit ? litRgb : shadowRgb;
      colors[i * 3] = rgb[0] ?? 0.22;
      colors[i * 3 + 1] = rgb[1] ?? 0.87;
      colors[i * 3 + 2] = rgb[2] ?? 0.65;
    }

    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(coords, 3));
    geometry.setAttribute("color", new BufferAttribute(colors, 3));
    this.trackLine = new Line(geometry, this.trackMaterial);
    this.trackLine.visible = this.trackVisible;
    this.group.add(this.trackLine);
  }

  public setTrackVisible(visible: boolean): void {
    this.trackVisible = visible;
    if (this.trackLine) {
      this.trackLine.visible = visible;
    }
  }

  public updateUniforms(
    visible: boolean,
    fovDeg: number,
    daylightFade: number,
    nightMode: boolean
  ): void {
    this.group.visible = visible;
    if (!visible) return;
    if (this.material.uniforms["uFovDeg"]) {
      this.material.uniforms["uFovDeg"].value = fovDeg;
    }
    if (this.material.uniforms["uDaylightFade"]) {
      this.material.uniforms["uDaylightFade"].value = daylightFade;
    }
    if (this.material.uniforms["uNightMode"]) {
      this.material.uniforms["uNightMode"].value = nightMode ? 1 : 0;
    }
  }

  public dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
    if (this.trackLine) {
      this.trackLine.geometry.dispose();
      this.trackLine = null;
    }
    this.trackMaterial.dispose();
  }
}
