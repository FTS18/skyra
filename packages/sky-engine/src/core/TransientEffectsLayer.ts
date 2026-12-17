import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Group,
  LineSegments,
  ShaderMaterial,
  Vector3
} from "three";
import type { CartesianVec3, CometTarget } from "@skyra/astro-core";

const COMET_RADIUS = 99.1;
const MAX_COMETS = 8;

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

function setScalarUniform(material: ShaderMaterial, name: string, value: number): void {
  const uniform = material.uniforms[name];
  if (uniform) uniform.value = value;
}

export class TransientEffectsLayer {
  public readonly group = new Group();
  private readonly cometGeo: BufferGeometry;
  private readonly cometMaterial: ShaderMaterial;

  private readonly scratchComet = new Vector3();
  private readonly scratchSun = new Vector3();
  private readonly scratchIon = new Vector3();
  private readonly scratchOrtho = new Vector3();
  private readonly scratchDust = new Vector3();
  private readonly scratchEnd = new Vector3();
  private readonly scratchHead = new Vector3();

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
    nightMode: boolean
  ): void {
    const nightVis = Math.max(0, 1 - daylightFade * 1.15) * (1 - bortleFactor * 0.45);
    setScalarUniform(this.cometMaterial, "uNightMode", nightMode ? 1 : 0);
    setScalarUniform(this.cometMaterial, "uOpacityScale", nightVis);
  }

  public dispose(): void {
    this.cometGeo.dispose();
    this.cometMaterial.dispose();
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
