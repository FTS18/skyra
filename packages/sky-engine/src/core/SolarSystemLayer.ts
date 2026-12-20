import {
  CanvasTexture,
  ClampToEdgeWrapping,
  Color,
  DoubleSide,
  Group,
  LinearFilter,
  Matrix4,
  Mesh,
  RingGeometry,
  ShaderMaterial,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  TextureLoader,
  Vector3,
  type Quaternion,
  type Texture
} from "three";
import {
  applyAtmosphericRefractionDeg,
  type CartesianVec3,
  type GalileanMoonTarget,
  type SolarSystemTarget
} from "@skyra/astro-core";
import { MOON_FRAGMENT_SHADER, MOON_VERTEX_SHADER } from "../shaders/moonShader.ts";
import {
  PLANET_FRAGMENT_SHADER,
  PLANET_VERTEX_SHADER,
  SATURN_RING_FRAGMENT_SHADER,
  SATURN_RING_VERTEX_SHADER
} from "../shaders/planetShader.ts";

const BODY_RADIUS = 99;
const GALILEAN_MOON_COUNT = 4;
const DEG_TO_RAD = Math.PI / 180;

const PLANET_TEXTURES: readonly [string, number, string][] = [
  ["jupiter", 0, "./data/textures/jupiter.webp"],
  ["mars", 1, "./data/textures/mars.webp"],
  ["venus", 2, "./data/textures/venus.webp"],
  ["uranus", 4, "./data/textures/uranus.webp"],
  ["neptune", 5, "./data/textures/neptune.webp"],
  ["mercury", 6, "./data/textures/mercury.webp"]
];

function createGlowTexture(): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
    grad.addColorStop(0, "rgba(255,255,255,1)");
    grad.addColorStop(0.26, "rgba(255,255,255,0.85)");
    grad.addColorStop(0.58, "rgba(255,255,255,0.22)");
    grad.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);
  }
  return new CanvasTexture(canvas);
}

function createSunCoronaTexture(): CanvasTexture {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const grad = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0.0, "rgba(255, 253, 240, 1.0)");
    grad.addColorStop(0.08, "rgba(255, 244, 200, 0.92)");
    grad.addColorStop(0.2, "rgba(253, 214, 130, 0.45)");
    grad.addColorStop(0.45, "rgba(251, 168, 72, 0.14)");
    grad.addColorStop(0.75, "rgba(249, 130, 44, 0.03)");
    grad.addColorStop(1.0, "rgba(249, 115, 22, 0.0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  return new CanvasTexture(canvas);
}

function createSaturnRingFallback(): CanvasTexture {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = 8;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, size, 0);
    grad.addColorStop(0.0, "rgba(254, 240, 138, 0.0)");
    grad.addColorStop(0.22, "rgba(254, 243, 199, 0.82)");
    grad.addColorStop(0.58, "rgba(253, 224, 130, 0.90)");
    grad.addColorStop(0.64, "rgba(20, 24, 38, 0.12)");
    grad.addColorStop(0.72, "rgba(246, 226, 170, 0.72)");
    grad.addColorStop(1.0, "rgba(254, 240, 138, 0.0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, 8);
  }
  return new CanvasTexture(canvas);
}

function buildRadialRingGeometry(innerRadius: number, outerRadius: number, segments: number): RingGeometry {
  const geo = new RingGeometry(innerRadius, outerRadius, segments);
  const pos = geo.attributes["position"];
  const uv = geo.attributes["uv"];
  if (pos && uv) {
    const span = Math.max(1e-4, outerRadius - innerRadius);
    for (let i = 0; i < pos.count; i += 1) {
      const r = Math.hypot(pos.getX(i), pos.getY(i));
      const u = Math.max(0, Math.min(1, (r - innerRadius) / span));
      uv.setXY(i, u, 0.5);
    }
    uv.needsUpdate = true;
  }
  return geo;
}

function createPlanetMaterial(kind: number): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader: PLANET_VERTEX_SHADER,
    fragmentShader: PLANET_FRAGMENT_SHADER,
    uniforms: {
      uPlanetMap: { value: null },
      uHasMap: { value: 0 },
      uSunDir: { value: new Vector3(1, 0, 0) },
      uNightMode: { value: 0 },
      uPlanetKind: { value: kind },
      uSpinPhase: { value: 0 },
      uTransitShadowDir: { value: new Vector3(0, 1, 0) },
      uHasTransitShadow: { value: 0 }
    }
  });
}

export class SolarSystemLayer {
  public readonly group = new Group();
  private readonly glowTexture: CanvasTexture;
  private readonly sunCoronaTexture: CanvasTexture;
  private readonly saturnRingFallback: CanvasTexture;
  private readonly textureLoader = new TextureLoader();
  private readonly loadedTextures: Texture[] = [];
  private readonly deferredPlanetTextures = new Map<string, { url: string; mat: ShaderMaterial }>();
  private readonly sprites = new Map<string, Sprite>();
  private readonly planetGeo: SphereGeometry;
  private readonly planetMeshes = new Map<string, Mesh<SphereGeometry, ShaderMaterial>>();
  private readonly galileanMoons: Sprite[] = [];
  private readonly moonMesh: Mesh<SphereGeometry, ShaderMaterial>;
  private readonly moonHalo: Sprite;
  private readonly saturnGroup = new Group();
  private readonly saturnRing: Mesh<RingGeometry, ShaderMaterial>;
  private readonly scratchBodyDir = new Vector3();
  private readonly scratchMoonWorld = new Vector3();
  private readonly scratchTanUp = new Vector3();
  private readonly scratchX = new Vector3();
  private readonly scratchY = new Vector3();
  private readonly scratchZ = new Vector3();
  private readonly scratchTransitVec = new Vector3();
  private readonly scratchBasis = new Matrix4();
  private readonly moonNorthEq = new Vector3(0, 1, 0);
  private jupiterMoonsVisible = false;
  private cachedMoonNames: readonly string[] = [];
  private disposed = false;

  public constructor() {
    this.glowTexture = createGlowTexture();
    this.sunCoronaTexture = createSunCoronaTexture();
    this.saturnRingFallback = createSaturnRingFallback();
    this.planetGeo = new SphereGeometry(0.42, 32, 32);
    const loader = this.textureLoader;

    const moonMat = new ShaderMaterial({
      vertexShader: MOON_VERTEX_SHADER,
      fragmentShader: MOON_FRAGMENT_SHADER,
      uniforms: {
        uMoonMap: { value: null },
        uHasMap: { value: 0 },
        uSunDir: { value: new Vector3(1, 0, 0) },
        uMoonDirWorld: { value: new Vector3(0, 1, 0) },
        uMoonDistKm: { value: 384400 },
        uNightMode: { value: 0 }
      }
    });
    this.moonMesh = new Mesh(new SphereGeometry(0.45, 48, 48), moonMat);
    this.moonMesh.renderOrder = 2;
    this.group.add(this.moonMesh);
    this.attachTexture(loader, "./data/textures/moon.webp", (tex) => {
      if (moonMat.uniforms["uMoonMap"]) moonMat.uniforms["uMoonMap"].value = tex;
      if (moonMat.uniforms["uHasMap"]) moonMat.uniforms["uHasMap"].value = 1;
    });

    this.moonHalo = new Sprite(
      new SpriteMaterial({
        map: this.glowTexture,
        color: new Color(0xe2e8f0),
        transparent: true,
        opacity: 0.42,
        depthWrite: false
      })
    );
    this.moonHalo.scale.set(2.9, 2.9, 1);
    this.group.add(this.moonHalo);

    const saturnMat = createPlanetMaterial(3);
    const saturnMesh = new Mesh(this.planetGeo, saturnMat);
    saturnMesh.scale.set(1, 0.9, 1);
    this.planetMeshes.set("saturn", saturnMesh);
    this.deferredPlanetTextures.set("saturn", {
      url: "./data/textures/saturn.webp",
      mat: saturnMat
    });

    const ringGeo = buildRadialRingGeometry(0.56, 1.32, 96);
    const ringMat = new ShaderMaterial({
      vertexShader: SATURN_RING_VERTEX_SHADER,
      fragmentShader: SATURN_RING_FRAGMENT_SHADER,
      side: DoubleSide,
      transparent: true,
      depthWrite: false,
      uniforms: {
        uRingMap: { value: this.saturnRingFallback },
        uSunDir: { value: new Vector3(1, 0, 0) },
        uPlanetCenterWorld: { value: new Vector3() },
        uPlanetRadiusWorld: { value: 0.42 },
        uNightMode: { value: 0 }
      }
    });
    this.saturnRing = new Mesh(ringGeo, ringMat);
    this.saturnGroup.add(saturnMesh, this.saturnRing);
    this.group.add(this.saturnGroup);
    this.attachTexture(loader, "./data/textures/saturn_ring.png", (tex) => {
      if (ringMat.uniforms["uRingMap"]) ringMat.uniforms["uRingMap"].value = tex;
    });

    for (const [id, kind, url] of PLANET_TEXTURES) {
      const mat = createPlanetMaterial(kind);
      const mesh = new Mesh(this.planetGeo, mat);
      if (id === "jupiter") mesh.scale.set(1, 0.93, 1);
      mesh.renderOrder = 2;
      mesh.visible = false;
      this.planetMeshes.set(id, mesh);
      this.group.add(mesh);
      this.deferredPlanetTextures.set(id, { url, mat });
    }

    for (let i = 0; i < GALILEAN_MOON_COUNT; i += 1) {
      const moonSprite = new Sprite(
        new SpriteMaterial({
          map: this.glowTexture,
          color: new Color(0xfef3c7),
          transparent: true,
          opacity: 0.85,
          depthWrite: false
        })
      );
      moonSprite.scale.set(0.18, 0.18, 1);
      moonSprite.visible = false;
      this.galileanMoons.push(moonSprite);
      this.group.add(moonSprite);
    }
  }

  public updateTargets(
    targets: readonly SolarSystemTarget[],
    sunDirWorld: Vector3,
    nightMode: boolean,
    fovDeg: number,
    galileanMoons: readonly GalileanMoonTarget[] = [],
    zenithEq?: Vector3,
    skyQuat?: Quaternion,
    simTimeMs = Date.now(),
    subHorizonVis = 0.35,
    selectedBodyId: string | null = null,
    bortleFactor = 0.125
  ): void {
    const syncShaderUniforms = (material: ShaderMaterial): void => {
      const sunUniform = material.uniforms["uSunDir"];
      if (sunUniform?.value instanceof Vector3) sunUniform.value.copy(sunDirWorld).normalize();
      if (material.uniforms["uNightMode"]) material.uniforms["uNightMode"].value = nightMode ? 1 : 0;
    };

    const elapsedHours = (simTimeMs - 946728000000) / 3_600_000;
    const SIDEREAL_PERIOD_HOURS: Record<string, number> = {
      jupiter: 9.925,
      mars: 24.6229,
      saturn: 10.656,
      uranus: -17.24,
      neptune: 16.11,
      venus: -5832.5,
      mercury: 1407.6
    };

    syncShaderUniforms(this.moonMesh.material);
    for (const [id, mesh] of this.planetMeshes) {
      syncShaderUniforms(mesh.material);
      const periodH = SIDEREAL_PERIOD_HOURS[id];
      if (periodH !== undefined && mesh.material.uniforms["uSpinPhase"]) {
        mesh.material.uniforms["uSpinPhase"].value = (((elapsedHours / periodH) % 1) + 1) % 1;
      }
    }
    syncShaderUniforms(this.saturnRing.material);

    const wideHaloBlend = Math.max(0, Math.min(1, (fovDeg - 14) / 26));
    const discBlend = Math.max(0, Math.min(1, (22 - fovDeg) / 16));
    const zoomSpriteScale = Math.max(0.32, Math.min(1.0, fovDeg / 65));

    for (const target of targets) {
      this.scratchBodyDir.set(target.unitPosition.x, target.unitPosition.y, target.unitPosition.z).normalize();
      if (zenithEq && target.horizontal.altitudeDeg > -1.5) {
        const refShiftDeg = applyAtmosphericRefractionDeg(target.horizontal.altitudeDeg) - target.horizontal.altitudeDeg;
        if (refShiftDeg > 0) {
          const zProj = this.scratchBodyDir.dot(zenithEq);
          this.scratchTanUp.copy(zenithEq).addScaledVector(this.scratchBodyDir, -zProj);
          if (this.scratchTanUp.lengthSq() > 1e-6) {
            this.scratchTanUp.normalize();
            this.scratchBodyDir.addScaledVector(this.scratchTanUp, refShiftDeg * DEG_TO_RAD).normalize();
          }
        }
      }
      const px = this.scratchBodyDir.x * BODY_RADIUS;
      const py = this.scratchBodyDir.y * BODY_RADIUS;
      const pz = this.scratchBodyDir.z * BODY_RADIUS;
      const isAboveHorizon = target.horizontal.altitudeDeg > -1.5;
      const isGhostSelected = !isAboveHorizon && selectedBodyId === target.id && subHorizonVis < 0.05;
      const bodyVisible = isAboveHorizon || subHorizonVis > 0.05 || isGhostSelected;
      const dimFactor = isAboveHorizon ? 1.0 : Math.max(0.32, Math.min(1.0, subHorizonVis));

      if (target.id === "moon") {
        this.moonMesh.position.set(px, py, pz);
        this.moonMesh.visible = isAboveHorizon || subHorizonVis > 0.85;
        this.scratchX.set(-px, -py, -pz).normalize();
        this.scratchZ.crossVectors(this.scratchX, this.moonNorthEq);
        if (this.scratchZ.lengthSq() < 1e-6) {
          this.scratchZ.set(0, 0, 1);
        } else {
          this.scratchZ.normalize();
        }
        this.scratchY.crossVectors(this.scratchZ, this.scratchX).normalize();
        this.scratchBasis.makeBasis(this.scratchX, this.scratchY, this.scratchZ);
        this.moonMesh.quaternion.setFromRotationMatrix(this.scratchBasis);

        this.scratchMoonWorld.copy(this.scratchBodyDir);
        if (skyQuat) this.scratchMoonWorld.applyQuaternion(skyQuat);
        this.scratchMoonWorld.normalize();
        const moonDirUniform = this.moonMesh.material.uniforms["uMoonDirWorld"];
        if (moonDirUniform?.value instanceof Vector3) {
          moonDirUniform.value.copy(this.scratchMoonWorld);
        }
        if (this.moonMesh.material.uniforms["uMoonDistKm"]) {
          this.moonMesh.material.uniforms["uMoonDistKm"].value = target.distanceKm ?? 384400;
        }
        this.moonHalo.position.set(px, py, pz);
        const showGhostHalo = !isAboveHorizon && (subHorizonVis > 0.05 || isGhostSelected);
        this.moonHalo.visible = (isAboveHorizon && wideHaloBlend > 0.02) || showGhostHalo;
        this.moonHalo.renderOrder = isGhostSelected ? 9 : 2;
        this.moonHalo.material.color.setHex(nightMode ? 0xef4444 : 0xe2e8f0);
        this.moonHalo.material.opacity = isAboveHorizon ? 0.42 * wideHaloBlend : dimFactor * 0.48;
        continue;
      }

      if (bodyVisible && discBlend > 0.01) {
        this.loadPlanetTextureIfNeeded(target.id);
      }

      if (target.id === "saturn") {
        this.saturnGroup.position.set(px, py, pz);
        this.saturnGroup.visible = (isAboveHorizon || subHorizonVis > 0.85) && discBlend > 0.05;
        const satScale = 0.55 + 0.55 * discBlend;
        this.saturnGroup.scale.setScalar(satScale);
        this.saturnGroup.lookAt(0, 0, 0);
        this.saturnGroup.rotateZ(0.42);
        const tiltDeg = target.ringTiltDeg ?? 18;
        this.saturnRing.rotation.set(((90 - tiltDeg) * Math.PI) / 180, 0, 0);
        const ringCenter = this.saturnRing.material.uniforms["uPlanetCenterWorld"];
        if (ringCenter?.value instanceof Vector3) {
          ringCenter.value.set(px, py, pz);
          if (skyQuat) ringCenter.value.applyQuaternion(skyQuat);
        }
        if (this.saturnRing.material.uniforms["uPlanetRadiusWorld"]) {
          this.saturnRing.material.uniforms["uPlanetRadiusWorld"].value = 0.42 * satScale;
        }
      } else {
        const planetMesh = this.planetMeshes.get(target.id);
        if (planetMesh) {
          planetMesh.position.set(px, py, pz);
          planetMesh.visible = (isAboveHorizon || subHorizonVis > 0.85) && discBlend > 0.08;
          const zoomMultiplier =
            target.id === "jupiter" ? 1.15 : target.id === "uranus" || target.id === "neptune" || target.id === "mercury" ? 0.56 : 0.72;
          planetMesh.scale.set(
            zoomMultiplier * discBlend,
            zoomMultiplier * (target.id === "jupiter" ? 0.93 : 1.0) * discBlend,
            zoomMultiplier * discBlend
          );
        }
      }

      if (target.id === "jupiter") {
        const showMoons = isAboveHorizon && fovDeg < 12 && galileanMoons.length > 0;
        this.jupiterMoonsVisible = showMoons;
        this.cachedMoonNames = galileanMoons.map((m) => m.name);
        const jupiterVisualRadius = 0.42 * 1.15 * discBlend;
        const jupiterMesh = this.planetMeshes.get("jupiter");
        let hasTransit = false;
        for (let i = 0; i < this.galileanMoons.length; i += 1) {
          const sprite = this.galileanMoons[i];
          const moon = galileanMoons[i];
          if (!sprite) continue;
          sprite.visible = showMoons && moon !== undefined;
          if (!showMoons || !moon) continue;
          sprite.position.set(
            px + moon.jupiterRadiiOffset.x * jupiterVisualRadius,
            py + moon.jupiterRadiiOffset.y * jupiterVisualRadius,
            pz + moon.jupiterRadiiOffset.z * jupiterVisualRadius
          );
          sprite.material.color.setHex(nightMode ? 0xf87171 : 0xfef3c7);

          this.scratchTransitVec.set(
            moon.jupiterRadiiOffset.x,
            moon.jupiterRadiiOffset.y,
            moon.jupiterRadiiOffset.z
          );
          if (skyQuat) this.scratchTransitVec.applyQuaternion(skyQuat);
          if (!hasTransit && this.scratchTransitVec.lengthSq() > 0.25) {
            const mNorm = this.scratchTransitVec.clone().normalize();
            if (mNorm.dot(sunDirWorld) > 0.96 && jupiterMesh) {
              hasTransit = true;
              const transitUniform = jupiterMesh.material.uniforms["uTransitShadowDir"];
              if (transitUniform?.value instanceof Vector3) transitUniform.value.copy(mNorm);
            }
          }
        }
        if (jupiterMesh?.material.uniforms["uHasTransitShadow"]) {
          jupiterMesh.material.uniforms["uHasTransitShadow"].value = hasTransit ? 1 : 0;
        }
      }

      let sprite = this.sprites.get(target.id);
      if (!sprite) {
        sprite = new Sprite(
          new SpriteMaterial({
            map: target.id === "sun" ? this.sunCoronaTexture : this.glowTexture,
            color: new Color(target.colorHex),
            transparent: true,
            depthWrite: false
          })
        );
        this.sprites.set(target.id, sprite);
        this.group.add(sprite);
      }

      const hasDisc = this.planetMeshes.has(target.id);
      const discRendered = (isAboveHorizon || subHorizonVis > 0.85) && hasDisc && discBlend >= 0.92;
      const planetLimitMag =
        6.2 - Math.pow(bortleFactor, 1.15) * 3.8 + Math.max(0, 68 - fovDeg) * 0.09;
      const isSelectedBody = selectedBodyId === target.id;
      const urbanPlanetVis =
        target.id === "sun" || target.id === "moon" || isSelectedBody
          ? 1
          : Math.max(0, Math.min(1, (planetLimitMag + 0.6 - target.magnitude) / 1.4));
      sprite.visible = bodyVisible && !discRendered && urbanPlanetVis > 0.02;
      sprite.renderOrder = isGhostSelected ? 9 : 2;
      sprite.position.set(px, py, pz);
      sprite.material.color.set(nightMode ? "#ef4444" : target.id === "sun" ? "#fff7ed" : target.colorHex);
      sprite.material.opacity =
        (isAboveHorizon
          ? hasDisc
            ? 1 - discBlend * 0.85
            : target.id === "sun"
              ? 0.92
              : 1
          : dimFactor * 0.55) * urbanPlanetVis;
      const scale = target.id === "sun" ? 15.0 : 3.0 * zoomSpriteScale;
      sprite.scale.set(scale, scale, 1);
    }
  }

  public getMoonSurfaceProjectionState(): {
    readonly visible: boolean;
    readonly centerEq: CartesianVec3;
    readonly quaternion: Quaternion;
    readonly radius: number;
  } {
    return {
      visible: this.moonMesh.visible,
      centerEq: {
        x: this.moonMesh.position.x,
        y: this.moonMesh.position.y,
        z: this.moonMesh.position.z
      },
      quaternion: this.moonMesh.quaternion,
      radius: 0.45
    };
  }

  public getVisibleGalileanMoonEntries(): readonly {
    readonly name: string;
    readonly unitEq: CartesianVec3;
  }[] {
    if (!this.jupiterMoonsVisible) return [];
    const entries: { readonly name: string; readonly unitEq: CartesianVec3 }[] = [];
    for (let i = 0; i < this.galileanMoons.length; i += 1) {
      const sprite = this.galileanMoons[i];
      const name = this.cachedMoonNames[i];
      if (!sprite || !sprite.visible || !name) continue;
      const len = sprite.position.length() || 1;
      entries.push({
        name,
        unitEq: { x: sprite.position.x / len, y: sprite.position.y / len, z: sprite.position.z / len }
      });
    }
    return entries;
  }

  public dispose(): void {
    this.disposed = true;
    this.deferredPlanetTextures.clear();
    for (const tex of this.loadedTextures) tex.dispose();
    this.loadedTextures.length = 0;
    this.moonMesh.geometry.dispose();
    this.moonMesh.material.dispose();
    this.moonHalo.material.dispose();
    this.planetGeo.dispose();
    for (const mesh of this.planetMeshes.values()) mesh.material.dispose();
    this.saturnRing.geometry.dispose();
    this.saturnRing.material.dispose();
    for (const sprite of this.galileanMoons) sprite.material.dispose();
    for (const sprite of this.sprites.values()) sprite.material.dispose();
    this.sprites.clear();
    this.glowTexture.dispose();
    this.sunCoronaTexture.dispose();
    this.saturnRingFallback.dispose();
  }

  private loadPlanetTextureIfNeeded(planetId: string): void {
    const entry = this.deferredPlanetTextures.get(planetId);
    if (!entry) return;
    this.deferredPlanetTextures.delete(planetId);
    this.attachTexture(this.textureLoader, entry.url, (tex) => {
      if (entry.mat.uniforms["uPlanetMap"]) entry.mat.uniforms["uPlanetMap"].value = tex;
      if (entry.mat.uniforms["uHasMap"]) entry.mat.uniforms["uHasMap"].value = 1;
    });
  }

  private attachTexture(
    loader: TextureLoader,
    url: string,
    onLoaded: (texture: Texture) => void
  ): void {
    loader.load(
      url,
      (texture) => {
        if (this.disposed) {
          texture.dispose();
          return;
        }
        texture.minFilter = LinearFilter;
        texture.magFilter = LinearFilter;
        texture.wrapS = ClampToEdgeWrapping;
        texture.wrapT = ClampToEdgeWrapping;
        this.loadedTextures.push(texture);
        onLoaded(texture);
      },
      undefined,
      () => {
        // Keep procedural planetary shading when offline before asset is cached.
      }
    );
  }
}
