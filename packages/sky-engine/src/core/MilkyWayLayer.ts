import {
  AdditiveBlending,
  BackSide,
  ClampToEdgeWrapping,
  LinearFilter,
  Mesh,
  RepeatWrapping,
  ShaderMaterial,
  SphereGeometry,
  TextureLoader,
  type Texture
} from "three";
import {
  MILKY_WAY_FRAGMENT_SHADER,
  MILKY_WAY_VERTEX_SHADER
} from "../shaders/milkyWay.ts";

const MILKY_WAY_TEXTURE_URL = "./data/textures/milkyway.webp";

export class MilkyWayLayer {
  public readonly mesh: Mesh<SphereGeometry, ShaderMaterial>;
  private readonly geometry: SphereGeometry;
  private readonly material: ShaderMaterial;
  private loadedTexture: Texture | null = null;
  private disposed = false;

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
        uMilkyWayMap: { value: null },
        uHasMap: { value: 0 },
        uVisibility: { value: 0.7 },
        uNightMode: { value: 0 },
        uSubHorizonVis: { value: 0.28 }
      }
    });
    this.mesh = new Mesh(this.geometry, this.material);
    this.mesh.renderOrder = -5;

    const loader = new TextureLoader();
    loader.load(
      MILKY_WAY_TEXTURE_URL,
      (texture) => {
        if (this.disposed) {
          texture.dispose();
          return;
        }
        texture.generateMipmaps = false;
        texture.minFilter = LinearFilter;
        texture.magFilter = LinearFilter;
        texture.wrapS = RepeatWrapping;
        texture.wrapT = ClampToEdgeWrapping;
        this.loadedTexture = texture;
        if (this.material.uniforms["uMilkyWayMap"]) {
          this.material.uniforms["uMilkyWayMap"].value = texture;
        }
        if (this.material.uniforms["uHasMap"]) {
          this.material.uniforms["uHasMap"].value = 1;
        }
      },
      undefined,
      () => {
        // Fallback procedural Milky Way remains active when offline without cached texture.
      }
    );
  }

  public update(visibility: number, nightMode: boolean, subHorizonVis = 0): void {
    if (this.material.uniforms["uVisibility"]) {
      this.material.uniforms["uVisibility"].value = visibility;
    }
    if (this.material.uniforms["uNightMode"]) {
      this.material.uniforms["uNightMode"].value = nightMode ? 1 : 0;
    }
    if (this.material.uniforms["uSubHorizonVis"]) {
      this.material.uniforms["uSubHorizonVis"].value = subHorizonVis;
    }
  }

  public dispose(): void {
    this.disposed = true;
    this.loadedTexture?.dispose();
    this.loadedTexture = null;
    this.geometry.dispose();
    this.material.dispose();
  }
}
