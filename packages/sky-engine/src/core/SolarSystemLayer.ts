import {
  CanvasTexture,
  Color,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  RingGeometry,
  ShaderMaterial,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  Vector3
} from "three";
import type { SolarSystemTarget } from "@skyra/astro-core";
import { MOON_FRAGMENT_SHADER, MOON_VERTEX_SHADER } from "../shaders/moonShader.ts";

const BODY_RADIUS = 99;

function createGlowTexture(): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
    grad.addColorStop(0, "rgba(255,255,255,1)");
    grad.addColorStop(0.28, "rgba(255,255,255,0.85)");
    grad.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);
  }
  return new CanvasTexture(canvas);
}

function createSaturnRingTexture(): CanvasTexture {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const half = size * 0.5;
    const grad = ctx.createRadialGradient(half, half, half * 0.44, half, half, half * 0.98);
    grad.addColorStop(0.0, "rgba(254, 240, 138, 0.0)");
    grad.addColorStop(0.14, "rgba(226, 206, 152, 0.28)");
    grad.addColorStop(0.26, "rgba(254, 243, 199, 0.85)");
    grad.addColorStop(0.56, "rgba(253, 224, 130, 0.92)");
    grad.addColorStop(0.62, "rgba(20, 24, 38, 0.14)");
    grad.addColorStop(0.69, "rgba(246, 226, 170, 0.72)");
    grad.addColorStop(0.92, "rgba(220, 198, 148, 0.35)");
    grad.addColorStop(1.0, "rgba(254, 240, 138, 0.0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  return new CanvasTexture(canvas);
}

export class SolarSystemLayer {
  public readonly group = new Group();
  private readonly glowTexture: CanvasTexture;
  private readonly saturnRingTexture: CanvasTexture;
  private readonly sprites = new Map<string, Sprite>();
  private readonly moonMesh: Mesh<SphereGeometry, ShaderMaterial>;
  private readonly moonHalo: Sprite;
  private readonly saturnGroup = new Group();
  private readonly saturnBody: Mesh<SphereGeometry, MeshBasicMaterial>;
  private readonly saturnRing: Mesh<RingGeometry, MeshBasicMaterial>;

  public constructor() {
    this.glowTexture = createGlowTexture();
    this.saturnRingTexture = createSaturnRingTexture();

    const moonGeo = new SphereGeometry(1.05, 48, 48);
    const moonMat = new ShaderMaterial({
      vertexShader: MOON_VERTEX_SHADER,
      fragmentShader: MOON_FRAGMENT_SHADER,
      uniforms: {
        uSunDir: { value: new Vector3(1, 0, 0) },
        uNightMode: { value: 0 }
      }
    });
    this.moonMesh = new Mesh(moonGeo, moonMat);
    this.moonMesh.renderOrder = 2;
    this.group.add(this.moonMesh);

    const moonHaloMat = new SpriteMaterial({
      map: this.glowTexture,
      color: new Color(0xe2e8f0),
      transparent: true,
      opacity: 0.45,
      depthWrite: false
    });
    this.moonHalo = new Sprite(moonHaloMat);
    this.moonHalo.scale.set(4.8, 4.8, 1);
    this.group.add(this.moonHalo);

    const saturnGeo = new SphereGeometry(0.42, 32, 32);
    const saturnMat = new MeshBasicMaterial({ color: 0xfde68a });
    this.saturnBody = new Mesh(saturnGeo, saturnMat);

    const ringGeo = new RingGeometry(0.56, 1.32, 64);
    const ringMat = new MeshBasicMaterial({
      map: this.saturnRingTexture,
      side: DoubleSide,
      transparent: true,
      opacity: 0.92,
      depthWrite: false
    });
    this.saturnRing = new Mesh(ringGeo, ringMat);
    this.saturnRing.rotation.x = Math.PI * 0.36;
    this.saturnRing.rotation.y = 0.35;

    this.saturnGroup.add(this.saturnBody);
    this.saturnGroup.add(this.saturnRing);
    this.group.add(this.saturnGroup);
  }

  public updateTargets(
    targets: readonly SolarSystemTarget[],
    sunDirWorld: Vector3,
    nightMode: boolean,
    fovDeg: number
  ): void {
    const moonSunUniform = this.moonMesh.material.uniforms["uSunDir"];
    if (moonSunUniform?.value instanceof Vector3) {
      moonSunUniform.value.copy(sunDirWorld).normalize();
    }
    if (this.moonMesh.material.uniforms["uNightMode"]) {
      this.moonMesh.material.uniforms["uNightMode"].value = nightMode ? 1 : 0;
    }

    const wideHaloBlend = Math.max(0, Math.min(1, (fovDeg - 14) / 26));
    const zoomSpriteScale = Math.max(0.32, Math.min(1.0, fovDeg / 65));

    for (const target of targets) {
      const px = target.unitPosition.x * BODY_RADIUS;
      const py = target.unitPosition.y * BODY_RADIUS;
      const pz = target.unitPosition.z * BODY_RADIUS;
      const isAboveHorizon = target.horizontal.altitudeDeg > -1.5;

      if (target.id === "moon") {
        this.moonMesh.position.set(px, py, pz);
        this.moonMesh.visible = isAboveHorizon;
        this.moonHalo.position.set(px, py, pz);
        this.moonHalo.visible = isAboveHorizon && wideHaloBlend > 0.02;
        this.moonHalo.material.color.setHex(nightMode ? 0xef4444 : 0xe2e8f0);
        this.moonHalo.material.opacity = 0.42 * wideHaloBlend;
        continue;
      }

      if (target.id === "saturn") {
        this.saturnGroup.position.set(px, py, pz);
        this.saturnGroup.visible = isAboveHorizon;
        this.saturnBody.material.color.setHex(nightMode ? 0xef4444 : 0xfde68a);
        this.saturnRing.material.color.setHex(nightMode ? 0xdc2626 : 0xffffff);
      }

      let sprite = this.sprites.get(target.id);
      if (!sprite) {
        const material = new SpriteMaterial({
          map: this.glowTexture,
          color: new Color(target.colorHex),
          transparent: true,
          depthWrite: false
        });
        sprite = new Sprite(material);
        this.sprites.set(target.id, sprite);
        this.group.add(sprite);
      }

      sprite.visible =
        isAboveHorizon && (target.id !== "saturn" || wideHaloBlend > 0.04);
      sprite.position.set(px, py, pz);
      sprite.material.color.set(nightMode ? "#ef4444" : target.colorHex);
      sprite.material.opacity = target.id === "saturn" ? wideHaloBlend : 1;
      const scale = target.id === "sun" ? 9.5 : 3.0 * zoomSpriteScale;
      sprite.scale.set(scale, scale, 1);
    }
  }

  public dispose(): void {
    this.moonMesh.geometry.dispose();
    this.moonMesh.material.dispose();
    this.moonHalo.material.dispose();
    this.saturnBody.geometry.dispose();
    this.saturnBody.material.dispose();
    this.saturnRing.geometry.dispose();
    this.saturnRing.material.dispose();
    for (const sprite of this.sprites.values()) {
      sprite.material.dispose();
    }
    this.sprites.clear();
    this.glowTexture.dispose();
    this.saturnRingTexture.dispose();
  }
}
