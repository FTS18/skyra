import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Group,
  LineSegments,
  ShaderMaterial,
  Vector3,
  type Quaternion
} from "three";
import {
  isMeteorShowerActive,
  METEOR_SHOWERS,
  type CartesianVec3,
  type CometTarget,
  type MeteorShowerTarget
} from "@skyra/astro-core";

const COMET_RADIUS = 99.1;
const METEOR_RADIUS = 98.9;
const MAX_COMETS = 8;
const MAX_ACTIVE_METEORS = 6;

const COMET_TAIL_VERTEX_SHADER = `
attribute float aAlpha;
attribute vec3 aColor;

varying float vAlpha;
varying vec3 vColor;
varying float vWorldAlt;

void main() {
  vec4 worldPos = modelMatrix * vec4(position, 1.0);
  vWorldAlt = normalize(worldPos.xyz).y;
  vAlpha = aAlpha;
  vColor = aColor;
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

const COMET_TAIL_FRAGMENT_SHADER = `
uniform float uNightMode;
uniform float uOpacityScale;

varying float vAlpha;
varying vec3 vColor;
varying float vWorldAlt;

void main() {
  float horizonFade = smoothstep(-0.02, 0.08, vWorldAlt);
  float alpha = clamp(vAlpha * uOpacityScale * horizonFade, 0.0, 1.0);
  if (alpha <= 0.01) discard;

  vec3 col = vColor;
  if (uNightMode > 0.5) {
    float lum = dot(col, vec3(0.299, 0.587, 0.114));
    col = vec3(lum * 1.3, lum * 0.1, lum * 0.06);
  }
  gl_FragColor = vec4(col, alpha);
}
`;

interface ActiveMeteor {
  readonly startUnitEq: Vector3;
  readonly streakDirEq: Vector3;
  readonly angularSpanRad: number;
  readonly durationSec: number;
  ageSec: number;
}

function setScalarUniform(material: ShaderMaterial, name: string, value: number): void {
  const uniform = material.uniforms[name];
  if (uniform) uniform.value = value;
}

function pickRandomActiveShower(
  showers: readonly MeteorShowerTarget[],
  simDate: Date,
  skyQuat: Quaternion
): MeteorShowerTarget | null {
  const testVec = new Vector3();
  const eligible: { readonly shower: MeteorShowerTarget; readonly weight: number }[] = [];
  let totalWeight = 0;
  for (const s of showers) {
    if (!isMeteorShowerActive(s, simDate)) continue;
    testVec.set(s.unitPosition.x, s.unitPosition.y, s.unitPosition.z).applyQuaternion(skyQuat);
    if (testVec.y < -0.18) continue;
    const altBoost = Math.max(0.25, testVec.y + 0.35);
    const weight = s.zhr * altBoost;
    totalWeight += weight;
    eligible.push({ shower: s, weight });
  }
  if (eligible.length === 0 || totalWeight <= 0) return null;

  let pick = Math.random() * totalWeight;
  for (const item of eligible) {
    pick -= item.weight;
    if (pick <= 0) return item.shower;
  }
  return eligible[0]?.shower ?? null;
}

export class TransientEffectsLayer {
  public readonly group = new Group();
  private readonly cometGeo: BufferGeometry;
  private readonly cometMaterial: ShaderMaterial;
  private readonly meteorGeo: BufferGeometry;
  private readonly meteorMaterial: ShaderMaterial;
  private readonly meteors: ActiveMeteor[] = [];
  private spawnCooldownSec = 2.0;

  private readonly scratchComet = new Vector3();
  private readonly scratchSun = new Vector3();
  private readonly scratchIon = new Vector3();
  private readonly scratchOrtho = new Vector3();
  private readonly scratchDust = new Vector3();
  private readonly scratchEnd = new Vector3();
  private readonly scratchHead = new Vector3();
  private readonly scratchBasisA = new Vector3();
  private readonly scratchBasisB = new Vector3();
  private readonly scratchWorldTest = new Vector3();

  public constructor() {
    this.cometGeo = new BufferGeometry();
    const cometSegments = MAX_COMETS * 6;
    this.cometGeo.setAttribute("position", new BufferAttribute(new Float32Array(cometSegments * 6), 3));
    this.cometGeo.setAttribute("aAlpha", new BufferAttribute(new Float32Array(cometSegments * 2), 1));
    this.cometGeo.setAttribute("aColor", new BufferAttribute(new Float32Array(cometSegments * 6), 3));
    this.cometGeo.setDrawRange(0, 0);

    this.cometMaterial = new ShaderMaterial({
      vertexShader: COMET_TAIL_VERTEX_SHADER,
      fragmentShader: COMET_TAIL_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      uniforms: { uNightMode: { value: 0 }, uOpacityScale: { value: 1 } }
    });
    const cometLines = new LineSegments(this.cometGeo, this.cometMaterial);
    cometLines.renderOrder = 2;
    this.group.add(cometLines);

    this.meteorGeo = new BufferGeometry();
    this.meteorGeo.setAttribute("position", new BufferAttribute(new Float32Array(MAX_ACTIVE_METEORS * 6), 3));
    this.meteorGeo.setAttribute("aAlpha", new BufferAttribute(new Float32Array(MAX_ACTIVE_METEORS * 2), 1));
    this.meteorGeo.setAttribute("aColor", new BufferAttribute(new Float32Array(MAX_ACTIVE_METEORS * 6), 3));
    this.meteorGeo.setDrawRange(0, 0);

    this.meteorMaterial = new ShaderMaterial({
      vertexShader: COMET_TAIL_VERTEX_SHADER,
      fragmentShader: COMET_TAIL_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      uniforms: { uNightMode: { value: 0 }, uOpacityScale: { value: 1 } }
    });
    const meteorLines = new LineSegments(this.meteorGeo, this.meteorMaterial);
    meteorLines.renderOrder = 3;
    this.group.add(meteorLines);
  }

  public updateComets(comets: readonly CometTarget[], sunUnitEq: CartesianVec3): void {
    const posAttr = this.cometGeo.getAttribute("position") as BufferAttribute;
    const alphaAttr = this.cometGeo.getAttribute("aAlpha") as BufferAttribute;
    const colAttr = this.cometGeo.getAttribute("aColor") as BufferAttribute;
    const pArr = posAttr.array as Float32Array;
    const aArr = alphaAttr.array as Float32Array;
    const cArr = colAttr.array as Float32Array;

    this.scratchSun.set(sunUnitEq.x, sunUnitEq.y, sunUnitEq.z).normalize();
    let vertIndex = 0;

    for (const comet of comets.slice(0, MAX_COMETS)) {
      this.scratchComet.set(comet.unitPosition.x, comet.unitPosition.y, comet.unitPosition.z).normalize();
      this.scratchIon.copy(this.scratchComet).sub(this.scratchSun);
      const radialComp = this.scratchIon.dot(this.scratchComet);
      this.scratchIon.addScaledVector(this.scratchComet, -radialComp);
      if (this.scratchIon.lengthSq() < 1e-4) continue;
      this.scratchIon.normalize();

      this.scratchOrtho.copy(this.scratchComet).cross(this.scratchIon).normalize();
      const brightness = Math.max(0.28, Math.min(1.0, (12 - comet.magnitude) / 9));
      const tailSpan = (0.045 + brightness * 0.068) * COMET_RADIUS;

      vertIndex = this.writeTailRay(
        pArr, aArr, cArr, vertIndex, this.scratchComet, this.scratchIon,
        tailSpan * 1.25, brightness * 0.78, 0.42, 0.80, 1.0
      );

      for (const spread of [0.16, 0.25, 0.34]) {
        this.scratchDust.copy(this.scratchIon).addScaledVector(this.scratchOrtho, spread).normalize();
        const fanGain = spread === 0.25 ? 0.56 : 0.32;
        vertIndex = this.writeTailRay(
          pArr, aArr, cArr, vertIndex, this.scratchComet, this.scratchDust,
          tailSpan * 0.88, brightness * fanGain, 0.96, 0.88, 0.72
        );
      }
    }

    posAttr.needsUpdate = true;
    alphaAttr.needsUpdate = true;
    colAttr.needsUpdate = true;
    this.cometGeo.setDrawRange(0, vertIndex);
  }

  public tick(
    daylightFade: number,
    bortleFactor: number,
    nightMode: boolean,
    simDate?: Date,
    skyQuat?: Quaternion,
    dtSeconds = 0.016
  ): void {
    const nightVis = Math.max(0, 1 - daylightFade * 1.15) * (1 - bortleFactor * 0.65);
    const cometFadeT = Math.max(0, Math.min(1, (bortleFactor - 0.32) / 0.53));
    const cometBortleMask = 1 - cometFadeT * cometFadeT * (3 - 2 * cometFadeT);
    const cometVis = Math.max(0, 1 - daylightFade * 1.15) * cometBortleMask;
    setScalarUniform(this.cometMaterial, "uNightMode", nightMode ? 1 : 0);
    setScalarUniform(this.cometMaterial, "uOpacityScale", cometVis);
    setScalarUniform(this.meteorMaterial, "uNightMode", nightMode ? 1 : 0);
    setScalarUniform(this.meteorMaterial, "uOpacityScale", nightVis);

    if (!simDate || !skyQuat || nightVis < 0.15) {
      this.meteors.length = 0;
      this.meteorGeo.setDrawRange(0, 0);
      return;
    }

    this.spawnCooldownSec -= dtSeconds;
    if (this.spawnCooldownSec <= 0 && this.meteors.length < MAX_ACTIVE_METEORS) {
      const activeShower = pickRandomActiveShower(METEOR_SHOWERS, simDate, skyQuat);
      if (activeShower) {
        this.spawnRadiantMeteor(activeShower, skyQuat);
        const zhrFactor = Math.max(0.25, Math.min(2.5, activeShower.zhr / 65));
        this.spawnCooldownSec = (2.6 + Math.random() * 4.2) / zhrFactor;
      } else {
        this.spawnCooldownSec = 3.0;
      }
    }

    this.advanceMeteors(dtSeconds);
  }

  public dispose(): void {
    this.cometGeo.dispose();
    this.cometMaterial.dispose();
    this.meteorGeo.dispose();
    this.meteorMaterial.dispose();
  }

  private spawnRadiantMeteor(shower: MeteorShowerTarget, skyQuat: Quaternion): void {
    const radiant = new Vector3(
      shower.unitPosition.x,
      shower.unitPosition.y,
      shower.unitPosition.z
    ).normalize();
    const refUp = Math.abs(radiant.y) > 0.9 ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0);
    this.scratchBasisA.crossVectors(radiant, refUp).normalize();
    this.scratchBasisB.crossVectors(radiant, this.scratchBasisA).normalize();

    const angle = Math.random() * Math.PI * 2;
    const radAxis = this.scratchBasisA
      .clone()
      .multiplyScalar(Math.cos(angle))
      .addScaledVector(this.scratchBasisB, Math.sin(angle))
      .normalize();

    // Meteors appear 14..48 deg outward from the true radiant and move radially away
    const distFromRadiantRad = ((14 + Math.random() * 34) * Math.PI) / 180;
    const startUnitEq = radiant
      .clone()
      .multiplyScalar(Math.cos(distFromRadiantRad))
      .addScaledVector(radAxis, Math.sin(distFromRadiantRad))
      .normalize();

    this.scratchWorldTest.copy(startUnitEq).applyQuaternion(skyQuat);
    if (this.scratchWorldTest.y < 0.04) return;

    const tangentAway = radAxis
      .clone()
      .addScaledVector(startUnitEq, -radAxis.dot(startUnitEq))
      .normalize();
    const durationSec = 0.28 + (70 / Math.max(25, shower.velocityKmS)) * 0.14;
    const angularSpanRad = ((4.5 + (shower.velocityKmS / 65) * 4.5) * Math.PI) / 180;

    this.meteors.push({
      startUnitEq,
      streakDirEq: tangentAway,
      angularSpanRad,
      durationSec,
      ageSec: 0
    });
  }

  private advanceMeteors(dtSeconds: number): void {
    const posAttr = this.meteorGeo.getAttribute("position") as BufferAttribute;
    const alphaAttr = this.meteorGeo.getAttribute("aAlpha") as BufferAttribute;
    const colAttr = this.meteorGeo.getAttribute("aColor") as BufferAttribute;
    const pArr = posAttr.array as Float32Array;
    const aArr = alphaAttr.array as Float32Array;
    const cArr = colAttr.array as Float32Array;

    let vertIdx = 0;
    for (let i = this.meteors.length - 1; i >= 0; i -= 1) {
      const m = this.meteors[i];
      if (!m) continue;
      m.ageSec += dtSeconds;
      if (m.ageSec >= m.durationSec) {
        this.meteors.splice(i, 1);
        continue;
      }

      const progress = m.ageSec / m.durationSec;
      const headT = Math.min(1, progress * 1.15);
      const tailT = Math.max(0, progress - 0.34);
      const intensity = Math.sin(progress * Math.PI);

      const head = m.startUnitEq
        .clone()
        .addScaledVector(m.streakDirEq, m.angularSpanRad * headT)
        .normalize()
        .multiplyScalar(METEOR_RADIUS);
      const tail = m.startUnitEq
        .clone()
        .addScaledVector(m.streakDirEq, m.angularSpanRad * tailT)
        .normalize()
        .multiplyScalar(METEOR_RADIUS);

      const b = vertIdx * 3;
      pArr[b] = tail.x;
      pArr[b + 1] = tail.y;
      pArr[b + 2] = tail.z;
      pArr[b + 3] = head.x;
      pArr[b + 4] = head.y;
      pArr[b + 5] = head.z;

      aArr[vertIdx] = 0;
      aArr[vertIdx + 1] = intensity * 0.92;

      // Subtle green magnesium ionization tail -> warm white-blue leading shock
      cArr[b] = 0.48;
      cArr[b + 1] = 0.94;
      cArr[b + 2] = 0.78;
      cArr[b + 3] = 0.96;
      cArr[b + 4] = 0.98;
      cArr[b + 5] = 1.0;

      vertIdx += 2;
    }

    posAttr.needsUpdate = true;
    alphaAttr.needsUpdate = true;
    colAttr.needsUpdate = true;
    this.meteorGeo.setDrawRange(0, vertIdx);
  }

  private writeTailRay(
    pArr: Float32Array,
    aArr: Float32Array,
    cArr: Float32Array,
    vertIndex: number,
    headUnit: Vector3,
    tailDir: Vector3,
    tailSpan: number,
    alpha: number,
    r: number,
    g: number,
    b: number
  ): number {
    this.scratchHead.copy(headUnit).multiplyScalar(COMET_RADIUS);
    this.scratchEnd.copy(this.scratchHead).addScaledVector(tailDir, tailSpan).normalize().multiplyScalar(COMET_RADIUS);
    const base = vertIndex * 3;
    pArr[base] = this.scratchHead.x;
    pArr[base + 1] = this.scratchHead.y;
    pArr[base + 2] = this.scratchHead.z;
    pArr[base + 3] = this.scratchEnd.x;
    pArr[base + 4] = this.scratchEnd.y;
    pArr[base + 5] = this.scratchEnd.z;

    aArr[vertIndex] = alpha;
    aArr[vertIndex + 1] = 0;

    cArr[base] = r;
    cArr[base + 1] = g;
    cArr[base + 2] = b;
    cArr[base + 3] = r;
    cArr[base + 4] = g;
    cArr[base + 5] = b;
    return vertIndex + 2;
  }
}
