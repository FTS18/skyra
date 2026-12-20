import { AdditiveBlending, BufferAttribute, BufferGeometry, Points, ShaderMaterial } from "three";
import type { DecodedStarCatalog } from "@skyra/astro-core";
import { STAR_FRAGMENT_SHADER, STAR_VERTEX_SHADER } from "../shaders/starField.ts";

const SKY_SPHERE_RADIUS = 100;

export function computeStarLimitingMagnitude(
  fovDeg: number,
  bortleFactor: number,
  daylightFade: number,
  magOffset = 0
): number {
  const zoomGain = Math.max(0, Math.min(6.2, Math.log2(68 / Math.max(fovDeg, 0.05)) * 1.45));
  const clampedBortle = Math.max(0, Math.min(1, bortleFactor));
  const baseLimit = 7.1 + (3.65 - 7.1) * Math.pow(clampedBortle, 1.15);
  return baseLimit + magOffset + zoomGain - daylightFade * 6.5;
}

export class StarLayer {
  public points: Points<BufferGeometry, ShaderMaterial> | null = null;
  public count = 0;

  private material: ShaderMaterial | null = null;
  private pixelRatio = 1;

  public getMaterial(): ShaderMaterial | null {
    return this.material;
  }

  public setPixelRatio(ratio: number): void {
    this.pixelRatio = ratio;
    if (this.material?.uniforms["uPixelRatio"]) {
      this.material.uniforms["uPixelRatio"].value = ratio;
    }
  }

  public setCatalog(catalog: DecodedStarCatalog): Points<BufferGeometry, ShaderMaterial> {
    this.dispose();
    const scaled = new Float32Array(catalog.positions.length);
    for (let i = 0; i < catalog.positions.length; i += 1) {
      scaled[i] = (catalog.positions[i] ?? 0) * SKY_SPHERE_RADIUS;
    }

    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(scaled, 3));
    geometry.setAttribute("aVelocity", new BufferAttribute(catalog.velocities, 3));
    geometry.setAttribute("aMagnitude", new BufferAttribute(catalog.magnitudes, 1));
    geometry.setAttribute("aBvColor", new BufferAttribute(catalog.bvColors, 1));

    const material = new ShaderMaterial({
      vertexShader: STAR_VERTEX_SHADER,
      fragmentShader: STAR_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      uniforms: {
        uPixelRatio: { value: this.pixelRatio },
        uBaseSize: { value: 2.2 },
        uFovDeg: { value: 68 },
        uDaylightFade: { value: 0 },
        uBortleDimming: { value: 0.125 },
        uTime: { value: 0 },
        uEpochYears: { value: 26.9 },
        uNightMode: { value: 0 },
        uSubHorizonVis: { value: 0.32 },
        uAtmosphereEnabled: { value: 1 },
        uMagOffset: { value: 0 }
      }
    });

    this.points = new Points(geometry, material);
    this.material = material;
    this.count = catalog.count;
    return this.points;
  }

  public updateUniforms(
    fovDeg: number,
    daylightFade: number,
    bortleFactor: number,
    timeSeconds: number,
    nightMode: boolean,
    subHorizonVis = 0,
    atmosphereEnabled = true,
    epochYears = 26.9,
    magOffset = 0,
    brightnessScale = 1
  ): void {
    if (!this.material) return;
    if (this.material.uniforms["uBaseSize"]) {
      this.material.uniforms["uBaseSize"].value = 2.2 * brightnessScale;
    }
    if (this.material.uniforms["uMagOffset"]) {
      this.material.uniforms["uMagOffset"].value = magOffset;
    }
    if (this.material.uniforms["uFovDeg"]) {
      this.material.uniforms["uFovDeg"].value = fovDeg;
    }
    if (this.material.uniforms["uDaylightFade"]) {
      this.material.uniforms["uDaylightFade"].value = daylightFade;
    }
    if (this.material.uniforms["uBortleDimming"]) {
      this.material.uniforms["uBortleDimming"].value = bortleFactor;
    }
    if (this.material.uniforms["uTime"]) {
      this.material.uniforms["uTime"].value = timeSeconds;
    }
    if (this.material.uniforms["uEpochYears"]) {
      this.material.uniforms["uEpochYears"].value = epochYears;
    }
    if (this.material.uniforms["uNightMode"]) {
      this.material.uniforms["uNightMode"].value = nightMode ? 1 : 0;
    }
    if (this.material.uniforms["uSubHorizonVis"]) {
      this.material.uniforms["uSubHorizonVis"].value = subHorizonVis;
    }
    if (this.material.uniforms["uAtmosphereEnabled"]) {
      this.material.uniforms["uAtmosphereEnabled"].value = atmosphereEnabled ? 1 : 0;
    }
  }

  public dispose(): void {
    if (!this.points) return;
    this.points.geometry.dispose();
    this.points.material.dispose();
    this.points = null;
    this.material = null;
    this.count = 0;
  }
}
