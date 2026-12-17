import {
  AdditiveBlending,
  BackSide,
  Mesh,
  ShaderMaterial,
  SphereGeometry
} from "three";
import {
  MILKY_WAY_FRAGMENT_SHADER,
  MILKY_WAY_VERTEX_SHADER
} from "../shaders/milkyWay.ts";

export class MilkyWayLayer {
  public readonly mesh: Mesh<SphereGeometry, ShaderMaterial>;
  private readonly geometry: SphereGeometry;
  private readonly material: ShaderMaterial;

  public constructor() {
    this.geometry = new SphereGeometry(105, 48, 32);
    this.material = new ShaderMaterial({
      vertexShader: MILKY_WAY_VERTEX_SHADER,
      fragmentShader: MILKY_WAY_FRAGMENT_SHADER,
      side: BackSide,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      uniforms: {
        uVisibility: { value: 0.7 },
        uNightMode: { value: 0 },
        uHorizonClip: { value: 1 }
      }
    });
    this.mesh = new Mesh(this.geometry, this.material);
    this.mesh.renderOrder = -5;
  }

  public update(visibility: number, nightMode: boolean, horizonClip = true): void {
    if (this.material.uniforms["uVisibility"]) {
      this.material.uniforms["uVisibility"].value = visibility;
    }
    if (this.material.uniforms["uNightMode"]) {
      this.material.uniforms["uNightMode"].value = nightMode ? 1 : 0;
    }
    if (this.material.uniforms["uHorizonClip"]) {
      this.material.uniforms["uHorizonClip"].value = horizonClip ? 1 : 0;
    }
  }

  public dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
