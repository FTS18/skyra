import { AdditiveBlending, BufferAttribute, BufferGeometry, Points, ShaderMaterial } from "three";
import type { CartesianVec3 } from "@skyra/astro-core";
import { DSO_FRAGMENT_SHADER, DSO_VERTEX_SHADER } from "../shaders/dsoField.ts";

export interface DsoCatalogItem {
  readonly id: string;
  readonly name: string;
  readonly dsoType: string;
  readonly dim?: string;
  readonly majArcmin?: number;
  readonly minArcmin?: number;
  readonly paDeg?: number;
  readonly magnitude: number;
  readonly raHours: number;
  readonly decDeg: number;
  readonly unitPosition: CartesianVec3;
}

const SKY_SPHERE_RADIUS = 99.2;
const DEG_TO_RAD = Math.PI / 180;

function parseDimAxes(item: DsoCatalogItem): { readonly maj: number; readonly min: number } {
  if (item.majArcmin && item.majArcmin > 0) {
    return { maj: item.majArcmin, min: item.minArcmin && item.minArcmin > 0 ? item.minArcmin : item.majArcmin };
  }
  const parts = (item.dim ?? "")
    .split(/x|×/i)
    .map((p) => Number.parseFloat(p.trim()))
    .filter((v) => Number.isFinite(v) && v > 0);
  const maj = parts[0] ?? 12;
  const min = parts[1] ?? maj;
  return { maj, min: Math.min(maj, min) };
}

function dsoVisualProps(dsoType: string): {
  readonly rgb: readonly [number, number, number];
  readonly morphology: number;
} {
  const t = dsoType.toLowerCase();
  if (
    t.includes("gx") ||
    t === "g" ||
    t === "s" ||
    t === "sb" ||
    t === "s0" ||
    t === "sd" ||
    t === "e" ||
    t === "i"
  ) {
    return { rgb: [0.98, 0.84, 0.58], morphology: 0 };
  }
  if (t === "pn" || t.includes("pn")) {
    return { rgb: [0.42, 0.88, 0.86], morphology: 4 };
  }
  if (t.includes("en") || t.includes("rn") || t === "sfr" || t === "bn") {
    return { rgb: [0.94, 0.62, 0.78], morphology: 1 };
  }
  if (t.includes("gc")) {
    return { rgb: [0.96, 0.9, 0.74], morphology: 3 };
  }
  return { rgb: [0.62, 0.84, 0.99], morphology: 2 };
}

export class DsoLayer {
  public points: Points<BufferGeometry, ShaderMaterial> | null = null;
  private material: ShaderMaterial | null = null;
  private pixelRatio = 1;
  private viewportHeight = 800;
  private visible = true;

  public setPixelRatio(ratio: number, viewportHeight?: number): void {
    this.pixelRatio = ratio;
    if (viewportHeight && viewportHeight > 0) {
      this.viewportHeight = viewportHeight;
    }
    if (this.material?.uniforms["uPixelRatio"]) {
      this.material.uniforms["uPixelRatio"].value = ratio;
    }
    if (this.material?.uniforms["uViewportHeight"]) {
      this.material.uniforms["uViewportHeight"].value = this.viewportHeight;
    }
  }

  public setCatalog(dsos: readonly DsoCatalogItem[]): Points<BufferGeometry, ShaderMaterial> {
    this.dispose();

    const count = dsos.length;
    const positions = new Float32Array(count * 3);
    const magnitudes = new Float32Array(count);
    const colors = new Float32Array(count * 3);
    const morphologies = new Float32Array(count);
    const majAxes = new Float32Array(count);
    const minAxes = new Float32Array(count);
    const paRads = new Float32Array(count);

    for (let i = 0; i < count; i += 1) {
      const item = dsos[i];
      if (!item) continue;
      const base = i * 3;
      positions[base] = item.unitPosition.x * SKY_SPHERE_RADIUS;
      positions[base + 1] = item.unitPosition.y * SKY_SPHERE_RADIUS;
      positions[base + 2] = item.unitPosition.z * SKY_SPHERE_RADIUS;
      magnitudes[i] = item.magnitude;

      const props = dsoVisualProps(item.dsoType);
      colors[base] = props.rgb[0];
      colors[base + 1] = props.rgb[1];
      colors[base + 2] = props.rgb[2];
      morphologies[i] = props.morphology;

      const axes = parseDimAxes(item);
      majAxes[i] = axes.maj;
      minAxes[i] = axes.min;
      paRads[i] = (item.paDeg ?? ((item.raHours * 15 + item.decDeg) % 180)) * DEG_TO_RAD;
    }

    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(positions, 3));
    geometry.setAttribute("aMagnitude", new BufferAttribute(magnitudes, 1));
    geometry.setAttribute("aColor", new BufferAttribute(colors, 3));
    geometry.setAttribute("aMorphology", new BufferAttribute(morphologies, 1));
    geometry.setAttribute("aMajArcmin", new BufferAttribute(majAxes, 1));
    geometry.setAttribute("aMinArcmin", new BufferAttribute(minAxes, 1));
    geometry.setAttribute("aPaRad", new BufferAttribute(paRads, 1));

    const material = new ShaderMaterial({
      vertexShader: DSO_VERTEX_SHADER,
      fragmentShader: DSO_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      uniforms: {
        uPixelRatio: { value: this.pixelRatio },
        uViewportHeight: { value: this.viewportHeight },
        uFovDeg: { value: 68 },
        uDaylightFade: { value: 0 },
        uBortleDimming: { value: 0.125 },
        uNightMode: { value: 0 },
        uSubHorizonVis: { value: 0.36 }
      }
    });

    this.points = new Points(geometry, material);
    this.material = material;
    return this.points;
  }

  public updateUniforms(
    visible: boolean,
    fovDeg: number,
    daylightFade: number,
    bortleFactor: number,
    nightMode: boolean,
    subHorizonVis = 0
  ): void {
    this.visible = visible;
    if (!this.points || !this.material) return;
    this.points.visible = this.visible;
    if (!this.visible) return;

    if (this.material.uniforms["uFovDeg"]) {
      this.material.uniforms["uFovDeg"].value = fovDeg;
    }
    if (this.material.uniforms["uDaylightFade"]) {
      this.material.uniforms["uDaylightFade"].value = daylightFade;
    }
    if (this.material.uniforms["uBortleDimming"]) {
      this.material.uniforms["uBortleDimming"].value = bortleFactor;
    }
    if (this.material.uniforms["uNightMode"]) {
      this.material.uniforms["uNightMode"].value = nightMode ? 1 : 0;
    }
    if (this.material.uniforms["uSubHorizonVis"]) {
      this.material.uniforms["uSubHorizonVis"].value = subHorizonVis;
    }
  }

  public dispose(): void {
    if (!this.points) return;
    this.points.geometry.dispose();
    this.points.material.dispose();
    this.points = null;
    this.material = null;
  }
}
