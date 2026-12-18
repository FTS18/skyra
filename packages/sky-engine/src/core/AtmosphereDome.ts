import { BackSide, Group, Mesh, ShaderMaterial, SphereGeometry, Vector3 } from "three";
import {
  ATMOSPHERE_FRAGMENT_SHADER,
  ATMOSPHERE_VERTEX_SHADER,
  GROUND_FRAGMENT_SHADER
} from "../shaders/atmosphere.ts";

export type HorizonProfile = "rural" | "mountain" | "urban" | "flat";
export type GroundMode = "translucent" | "solid" | "off";

function horizonProfileCode(profile: HorizonProfile): number {
  switch (profile) {
    case "mountain":
      return 1;
    case "urban":
      return 2;
    case "flat":
      return 3;
    default:
      return 0;
  }
}

export class AtmosphereDome {
  public readonly group = new Group();
  public readonly mesh: Mesh<SphereGeometry, ShaderMaterial>;
  public readonly groundMesh: Mesh<SphereGeometry, ShaderMaterial>;
  private readonly geometry: SphereGeometry;
  private readonly groundGeometry: SphereGeometry;
  private readonly material: ShaderMaterial;
  private readonly groundMaterial: ShaderMaterial;

  public constructor() {
    const uniforms = {
      uSunDir: { value: new Vector3(0, -0.5, -0.86) },
      uBortleFactor: { value: 0.35 },
      uNightMode: { value: 0 },
      uAtmosphereEnabled: { value: 1 },
      uHorizonProfile: { value: 0 },
      uZoomGroundOpacity: { value: 1 },
      uGroundAlpha: { value: 0.56 }
    };

    this.geometry = new SphereGeometry(140, 48, 32);
    this.material = new ShaderMaterial({
      vertexShader: ATMOSPHERE_VERTEX_SHADER,
      fragmentShader: ATMOSPHERE_FRAGMENT_SHADER,
      side: BackSide,
      depthWrite: false,
      uniforms
    });
    this.mesh = new Mesh(this.geometry, this.material);
    this.mesh.renderOrder = -10;

    this.groundGeometry = new SphereGeometry(96, 72, 36);
    this.groundMaterial = new ShaderMaterial({
      vertexShader: ATMOSPHERE_VERTEX_SHADER,
      fragmentShader: GROUND_FRAGMENT_SHADER,
      side: BackSide,
      transparent: true,
      depthWrite: false,
      uniforms
    });
    this.groundMesh = new Mesh(this.groundGeometry, this.groundMaterial);
    this.groundMesh.renderOrder = 8;

    this.group.add(this.mesh);
    this.group.add(this.groundMesh);
  }

  public update(
    sunDirWorld: Vector3,
    bortleFactor: number,
    atmosphereEnabled: boolean,
    nightMode: boolean,
    horizonProfile: HorizonProfile = "rural",
    zoomGroundOpacity = 1,
    groundMode: GroundMode = "translucent"
  ): void {
    this.groundMesh.visible = groundMode !== "off";
    const groundAlpha = groundMode === "solid" ? 1.0 : groundMode === "translucent" ? 0.54 : 0.0;
    if (this.material.uniforms["uGroundAlpha"]) {
      this.material.uniforms["uGroundAlpha"].value = groundAlpha;
    }
    const sunUniform = this.material.uniforms["uSunDir"];
    if (sunUniform?.value instanceof Vector3) {
      sunUniform.value.copy(sunDirWorld).normalize();
    }
    if (this.material.uniforms["uBortleFactor"]) {
      this.material.uniforms["uBortleFactor"].value = atmosphereEnabled ? bortleFactor : 0.05;
    }
    if (this.material.uniforms["uAtmosphereEnabled"]) {
      this.material.uniforms["uAtmosphereEnabled"].value = atmosphereEnabled ? 1 : 0;
    }
    if (this.material.uniforms["uNightMode"]) {
      this.material.uniforms["uNightMode"].value = nightMode ? 1 : 0;
    }
    if (this.material.uniforms["uHorizonProfile"]) {
      this.material.uniforms["uHorizonProfile"].value = horizonProfileCode(horizonProfile);
    }
    if (this.material.uniforms["uZoomGroundOpacity"]) {
      this.material.uniforms["uZoomGroundOpacity"].value = zoomGroundOpacity;
    }
  }

  public dispose(): void {
    this.geometry.dispose();
    this.groundGeometry.dispose();
    this.material.dispose();
    this.groundMaterial.dispose();
  }
}
