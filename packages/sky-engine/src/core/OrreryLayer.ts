import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  ClampToEdgeWrapping,
  DoubleSide,
  Group,
  LinearFilter,
  LineBasicMaterial,
  LineLoop,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PerspectiveCamera,
  PointLight,
  RingGeometry,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  TextureLoader,
  Vector3,
  type Texture
} from "three";
import { getOrreryState, type CometSeed, type OrreryBodyState, type OrreryOrbitPoint } from "@skyra/astro-core";

export interface OrreryLabelItem {
  readonly id: string;
  readonly name: string;
  readonly worldPos: Vector3;
  readonly colorHex: string;
}

const SUN_COLOR = 0xfef08a;

function scaleAuVector(p: OrreryOrbitPoint, target: Vector3): Vector3 {
  const r = Math.hypot(p.x, p.y, p.z);
  if (r < 1e-6) return target.set(0, 0, 0);
  const scaled = 3.2 * Math.pow(r, 0.56);
  const ratio = scaled / r;
  return target.set(p.x * ratio, p.y * ratio, p.z * ratio);
}

export class OrreryLayer {
  public readonly group = new Group();
  public readonly camera: PerspectiveCamera;

  private readonly planetGeo: SphereGeometry;
  private readonly cometGeo: SphereGeometry;
  private readonly sunMesh: Mesh;
  private readonly sunGlow: Sprite;
  private readonly pointLight: PointLight;
  private readonly bodyMeshes = new Map<string, Mesh>();
  private readonly orbitLines = new Map<string, LineLoop>();
  private readonly cometMeshes = new Map<string, Mesh>();
  private readonly moonMesh: Mesh;
  private readonly saturnRing: Mesh;
  private readonly textures: Texture[] = [];
  private readonly scratchVec = new Vector3();

  private yawDeg = 35;
  private pitchDeg = 32;
  private distance = 18;
  private disposed = false;

  public constructor() {
    this.group.visible = false;
    this.camera = new PerspectiveCamera(48, 16 / 9, 0.1, 250);
    this.updateCameraTransform();

    this.planetGeo = new SphereGeometry(0.45, 28, 28);
    this.cometGeo = new SphereGeometry(0.18, 12, 12);

    this.pointLight = new PointLight(0xfffbeb, 3.8, 0, 0);
    this.group.add(this.pointLight);

    this.sunMesh = new Mesh(
      new SphereGeometry(0.92, 32, 32),
      new MeshBasicMaterial({ color: SUN_COLOR })
    );
    this.group.add(this.sunMesh);

    const glowCanvas = document.createElement("canvas");
    glowCanvas.width = 64;
    glowCanvas.height = 64;
    const gctx = glowCanvas.getContext("2d");
    if (gctx) {
      const grad = gctx.createRadialGradient(32, 32, 4, 32, 32, 30);
      grad.addColorStop(0, "rgba(254, 240, 138, 0.95)");
      grad.addColorStop(0.45, "rgba(251, 191, 36, 0.35)");
      grad.addColorStop(1, "rgba(251, 191, 36, 0)");
      gctx.fillStyle = grad;
      gctx.fillRect(0, 0, 64, 64);
    }
    const glowTex = new CanvasTexture(glowCanvas);
    this.textures.push(glowTex);

    const sprMat = new SpriteMaterial({
      map: glowTex,
      color: 0xfef08a,
      transparent: true,
      opacity: 0.72,
      blending: AdditiveBlending,
      depthWrite: false
    });
    this.sunGlow = new Sprite(sprMat);
    this.sunGlow.scale.set(4.5, 4.5, 1);
    this.group.add(this.sunGlow);

    const loader = new TextureLoader();
    const moonMat = new MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.85, metalness: 0.05 });
    this.moonMesh = new Mesh(new SphereGeometry(0.16, 16, 16), moonMat);
    this.group.add(this.moonMesh);
    this.loadTexture(loader, "./data/textures/moon.webp", (tex) => {
      moonMat.map = tex;
      moonMat.needsUpdate = true;
    });

    const ringGeo = new RingGeometry(0.62, 1.15, 48);
    ringGeo.rotateX(Math.PI / 2 - 0.46);
    this.saturnRing = new Mesh(
      ringGeo,
      new MeshBasicMaterial({
        color: 0xfde68a,
        side: DoubleSide,
        transparent: true,
        opacity: 0.72,
        depthWrite: false
      })
    );
    this.group.add(this.saturnRing);
  }

  public setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  public applyDragDelta(dx: number, dy: number, height: number): void {
    const scale = 180 / Math.max(240, height);
    this.yawDeg -= dx * scale;
    this.pitchDeg = Math.max(-82, Math.min(86, this.pitchDeg + dy * scale * 0.75));
    this.updateCameraTransform();
  }

  public applyZoomDelta(deltaY: number): void {
    const factor = deltaY > 0 ? 1.1 : 0.91;
    this.distance = Math.max(4.5, Math.min(48, this.distance * factor));
    this.updateCameraTransform();
  }

  public update(
    simTimeMs: number,
    cometSeeds: readonly CometSeed[],
    nightMode: boolean
  ): readonly OrreryLabelItem[] {
    const state = getOrreryState(new Date(simTimeMs), cometSeeds);
    const labels: OrreryLabelItem[] = [
      { id: "orr-sun", name: "Sun", worldPos: new Vector3(0, 0, 0), colorHex: nightMode ? "#f87171" : "#fef08a" }
    ];

    for (const body of state.bodies) {
      const mesh = this.ensureBodyMesh(body, nightMode);
      scaleAuVector(body.position, mesh.position);
      if (body.id === "saturn") {
        this.saturnRing.position.copy(mesh.position);
      }
      this.ensureOrbitLine(body, nightMode);
      labels.push({
        id: `orr-${body.id}`,
        name: body.name,
        worldPos: mesh.position.clone(),
        colorHex: nightMode ? "#fca5a5" : body.colorHex
      });
    }

    scaleAuVector(state.moonPosition, this.moonMesh.position);
    labels.push({
      id: "orr-moon",
      name: "Moon",
      worldPos: this.moonMesh.position.clone(),
      colorHex: nightMode ? "#f87171" : "#cbd5e1"
    });

    for (const comet of state.comets) {
      let cMesh = this.cometMeshes.get(comet.id);
      if (!cMesh) {
        cMesh = new Mesh(this.cometGeo, new MeshBasicMaterial({ color: 0x67e8f9 }));
        this.cometMeshes.set(comet.id, cMesh);
        this.group.add(cMesh);
      }
      scaleAuVector(comet.position, cMesh.position);
      labels.push({
        id: `orr-${comet.id}`,
        name: comet.name,
        worldPos: cMesh.position.clone(),
        colorHex: nightMode ? "#fda4af" : "#67e8f9"
      });
    }

    this.sunGlow.material.color.setHex(nightMode ? 0xdc2626 : SUN_COLOR);
    return labels;
  }

  public dispose(): void {
    this.disposed = true;
    for (const tex of this.textures) tex.dispose();
    this.planetGeo.dispose();
    this.cometGeo.dispose();
    this.sunMesh.geometry.dispose();
    (this.sunMesh.material as MeshBasicMaterial).dispose();
    this.sunGlow.material.dispose();
    this.moonMesh.geometry.dispose();
    (this.moonMesh.material as MeshStandardMaterial).dispose();
    this.saturnRing.geometry.dispose();
    (this.saturnRing.material as MeshBasicMaterial).dispose();
    for (const m of this.bodyMeshes.values()) (m.material as MeshStandardMaterial).dispose();
    for (const o of this.orbitLines.values()) {
      o.geometry.dispose();
      (o.material as LineBasicMaterial).dispose();
    }
    for (const c of this.cometMeshes.values()) (c.material as MeshBasicMaterial).dispose();
  }

  private ensureBodyMesh(body: OrreryBodyState, nightMode: boolean): Mesh {
    let mesh = this.bodyMeshes.get(body.id);
    if (!mesh) {
      const mat = new MeshStandardMaterial({ color: body.colorHex, roughness: 0.72, metalness: 0.08 });
      mesh = new Mesh(this.planetGeo, mat);
      mesh.scale.setScalar(body.radiusScale);
      this.bodyMeshes.set(body.id, mesh);
      this.group.add(mesh);
      const texFile = body.id === "earth" ? "earth" : body.id;
      if (texFile !== "earth") {
        this.loadTexture(new TextureLoader(), `./data/textures/${texFile}.webp`, (tex) => {
          mat.map = tex;
          mat.color.setHex(0xffffff);
          mat.needsUpdate = true;
        });
      }
    }
    const mat = mesh.material as MeshStandardMaterial;
    if (!mat.map) {
      mat.color.set(nightMode ? "#ef4444" : body.colorHex);
    }
    return mesh;
  }

  private ensureOrbitLine(body: OrreryBodyState, nightMode: boolean): void {
    let loop = this.orbitLines.get(body.id);
    if (!loop) {
      const pts = body.orbitPoints;
      const coords = new Float32Array(pts.length * 3);
      for (let i = 0; i < pts.length; i += 1) {
        const pt = pts[i];
        if (!pt) continue;
        scaleAuVector(pt, this.scratchVec);
        coords[i * 3] = this.scratchVec.x;
        coords[i * 3 + 1] = this.scratchVec.y;
        coords[i * 3 + 2] = this.scratchVec.z;
      }
      const geo = new BufferGeometry();
      geo.setAttribute("position", new BufferAttribute(coords, 3));
      const mat = new LineBasicMaterial({
        color: body.id === "earth" ? 0x38bdf8 : 0x475569,
        transparent: true,
        opacity: body.id === "earth" ? 0.56 : 0.34
      });
      loop = new LineLoop(geo, mat);
      this.orbitLines.set(body.id, loop);
      this.group.add(loop);
    }
    const mat = loop.material as LineBasicMaterial;
    mat.color.setHex(nightMode ? 0x991b1b : body.id === "earth" ? 0x38bdf8 : 0x64748b);
  }

  private loadTexture(loader: TextureLoader, url: string, onLoad: (tex: Texture) => void): void {
    loader.load(
      url,
      (tex) => {
        if (this.disposed) {
          tex.dispose();
          return;
        }
        tex.minFilter = LinearFilter;
        tex.magFilter = LinearFilter;
        tex.wrapS = ClampToEdgeWrapping;
        tex.wrapT = ClampToEdgeWrapping;
        this.textures.push(tex);
        onLoad(tex);
      },
      undefined,
      () => {
        // Offline procedural fallback color remains active cleanly.
      }
    );
  }

  private updateCameraTransform(): void {
    const yaw = (this.yawDeg * Math.PI) / 180;
    const pitch = (this.pitchDeg * Math.PI) / 180;
    const r = this.distance;
    const x = r * Math.cos(pitch) * Math.sin(yaw);
    const y = r * Math.sin(pitch);
    const z = r * Math.cos(pitch) * Math.cos(yaw);
    this.camera.position.set(x, y, z);
    this.camera.lookAt(0, 0, 0);
    this.camera.updateMatrixWorld();
  }
}
