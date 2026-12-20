import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  Group,
  LineDashedMaterial,
  LineSegments,
  Mesh,
  ShaderMaterial,
  Vector3
} from "three";
import {
  CHINESE_MANSIONS,
  CLASSICAL_GREEK_ASTERISMS,
  INDIAN_NAKSHATRAS,
  type CartesianVec3,
  type CultureAsterism,
  type SkyCultureMode
} from "@skyra/astro-core";

export interface ConstellationCatalogItem {
  readonly id: string;
  readonly name: string;
  readonly center: CartesianVec3;
  readonly segments: readonly [CartesianVec3, CartesianVec3][];
  readonly boundarySegments?: readonly [CartesianVec3, CartesianVec3][];
}

const CONSTELLATION_RADIUS = 99.5;
const BOUNDARY_RADIUS = 99.3;
const ART_RADIUS = 99.6;

const ART_VERTEX_SHADER = `
attribute float aAlpha;
varying float vAlpha;
varying float vWorldAlt;

void main() {
  vec4 worldPos = modelMatrix * vec4(position, 1.0);
  vWorldAlt = normalize(worldPos.xyz).y;
  vAlpha = aAlpha;
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

const ART_FRAGMENT_SHADER = `
uniform vec3 uColor;
uniform float uOpacity;
uniform float uSubHorizonVis;
uniform float uBortleFactor;

varying float vAlpha;
varying float vWorldAlt;

void main() {
  float topEdge = mix(0.08, 0.28, smoothstep(0.25, 1.0, uBortleFactor));
  float bottomEdge = mix(-0.01, 0.05, smoothstep(0.45, 1.0, uBortleFactor));
  float horizonMask = mix(uSubHorizonVis, 1.0, smoothstep(bottomEdge, topEdge, vWorldAlt));
  float alpha = uOpacity * vAlpha * horizonMask;
  if (alpha <= 0.004) discard;
  gl_FragColor = vec4(uColor, alpha);
}
`;

function buildArtworkGeometry(items: readonly ConstellationCatalogItem[]): BufferGeometry {
  const positions: number[] = [];
  const alphas: number[] = [];
  const centerVec = new Vector3();
  const east = new Vector3();
  const north = new Vector3();
  const refUp = new Vector3();
  const ptVec = new Vector3();

  for (const item of items) {
    if (item.segments.length === 0) continue;
    centerVec.set(item.center.x, item.center.y, item.center.z).normalize();
    refUp.set(0, Math.abs(centerVec.y) > 0.9 ? 0 : 1, Math.abs(centerVec.y) > 0.9 ? 1 : 0);
    east.crossVectors(refUp, centerVec).normalize();
    north.crossVectors(centerVec, east).normalize();

    const uniqueVerts: { readonly x: number; readonly y: number; readonly z: number; readonly ang: number }[] = [];
    for (const [a, b] of item.segments) {
      for (const v of [a, b]) {
        const dup = uniqueVerts.some(
          (u) => Math.abs(u.x - v.x) < 1e-4 && Math.abs(u.y - v.y) < 1e-4 && Math.abs(u.z - v.z) < 1e-4
        );
        if (dup) continue;
        ptVec.set(v.x, v.y, v.z).sub(centerVec);
        const ang = Math.atan2(ptVec.dot(north), ptVec.dot(east));
        uniqueVerts.push({ x: v.x, y: v.y, z: v.z, ang });
      }
    }
    if (uniqueVerts.length < 3) continue;
    uniqueVerts.sort((p, q) => p.ang - q.ang);

    for (let i = 0; i < uniqueVerts.length; i += 1) {
      const p1 = uniqueVerts[i];
      const p2 = uniqueVerts[(i + 1) % uniqueVerts.length];
      if (!p1 || !p2) continue;

      positions.push(
        centerVec.x * ART_RADIUS,
        centerVec.y * ART_RADIUS,
        centerVec.z * ART_RADIUS,
        p1.x * ART_RADIUS,
        p1.y * ART_RADIUS,
        p1.z * ART_RADIUS,
        p2.x * ART_RADIUS,
        p2.y * ART_RADIUS,
        p2.z * ART_RADIUS
      );
      alphas.push(0.95, 0.08, 0.08);
    }
  }

  const geo = new BufferGeometry();
  geo.setAttribute("position", new BufferAttribute(new Float32Array(positions), 3));
  geo.setAttribute("aAlpha", new BufferAttribute(new Float32Array(alphas), 1));
  return geo;
}

const LINE_VERTEX_SHADER = `
attribute float aSegT;

varying float vWorldAltitude;
varying float vSegT;

void main() {
  vec4 worldPos = modelMatrix * vec4(position, 1.0);
  vWorldAltitude = normalize(worldPos.xyz).y;
  vSegT = aSegT;
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

const LINE_FRAGMENT_SHADER = `
uniform vec3 uColor;
uniform float uOpacity;
uniform float uSubHorizonVis;
uniform float uGapStrength;
uniform float uBortleFactor;

varying float vWorldAltitude;
varying float vSegT;

void main() {
  // Fade constellation stick lines softly into horizon haze below ~15 deg under urban skies.
  float topEdge = mix(0.11, 0.30, smoothstep(0.25, 1.0, uBortleFactor));
  float bottomEdge = mix(-0.01, 0.05, smoothstep(0.45, 1.0, uBortleFactor));
  float horizonMask = mix(uSubHorizonVis, 1.0, smoothstep(bottomEdge, topEdge, vWorldAltitude));
  float endGap = mix(1.0, smoothstep(0.0, 0.05, vSegT) * smoothstep(1.0, 0.95, vSegT), uGapStrength);
  float alpha = uOpacity * horizonMask * endGap;
  if (alpha <= 0.01) discard;
  gl_FragColor = vec4(uColor, alpha);
}
`;

function buildSegmentGeometry(
  segments: readonly [CartesianVec3, CartesianVec3][],
  radius: number
): BufferGeometry {
  const positions = new Float32Array(segments.length * 6);
  const segTs = new Float32Array(segments.length * 2);
  let offset = 0;
  let tOffset = 0;
  for (const [a, b] of segments) {
    positions[offset] = a.x * radius;
    positions[offset + 1] = a.y * radius;
    positions[offset + 2] = a.z * radius;
    positions[offset + 3] = b.x * radius;
    positions[offset + 4] = b.y * radius;
    positions[offset + 5] = b.z * radius;
    segTs[tOffset] = 0;
    segTs[tOffset + 1] = 1;
    offset += 6;
    tOffset += 2;
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(positions, 3));
  geometry.setAttribute("aSegT", new BufferAttribute(segTs, 1));
  return geometry;
}

export class ConstellationLayer {
  public readonly group = new Group();
  public lines: LineSegments | null = null;
  private geometry: BufferGeometry | null = null;
  private artMesh: Mesh<BufferGeometry, ShaderMaterial> | null = null;
  private artVisible = false;
  private nakshatraLines: LineSegments | null = null;
  private chineseLines: LineSegments | null = null;
  private classicalLines: LineSegments | null = null;
  private selectedLines: LineSegments | null = null;
  private selectedBoundary: LineSegments | null = null;
  private catalog: readonly ConstellationCatalogItem[] = [];
  private selectedName: string | null = null;
  private skyCulture: SkyCultureMode = "western";

  private readonly material: ShaderMaterial;
  private readonly nakshatraMaterial: ShaderMaterial;
  private readonly chineseMaterial: ShaderMaterial;
  private readonly classicalMaterial: ShaderMaterial;
  private readonly selectedLineMaterial: ShaderMaterial;
  private readonly boundaryMaterial: LineDashedMaterial;
  private readonly artMaterial: ShaderMaterial;

  public constructor() {
    this.artMaterial = new ShaderMaterial({
      vertexShader: ART_VERTEX_SHADER,
      fragmentShader: ART_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      blending: AdditiveBlending,
      uniforms: {
        uColor: { value: new Color(0x60a5fa) },
        uOpacity: { value: 0.14 },
        uSubHorizonVis: { value: 0.32 },
        uBortleFactor: { value: 0.125 }
      }
    });
    this.material = new ShaderMaterial({
      vertexShader: LINE_VERTEX_SHADER,
      fragmentShader: LINE_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      uniforms: {
        uColor: { value: new Color(0x38bdf8) },
        uOpacity: { value: 0.24 },
        uSubHorizonVis: { value: 0.32 },
        uGapStrength: { value: 1 },
        uBortleFactor: { value: 0.125 }
      }
    });

    this.selectedLineMaterial = new ShaderMaterial({
      vertexShader: LINE_VERTEX_SHADER,
      fragmentShader: LINE_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      uniforms: {
        uColor: { value: new Color(0xe0f2fe) },
        uOpacity: { value: 0.92 },
        uSubHorizonVis: { value: 0.45 },
        uGapStrength: { value: 1 },
        uBortleFactor: { value: 0.125 }
      }
    });

    this.nakshatraMaterial = new ShaderMaterial({
      vertexShader: LINE_VERTEX_SHADER,
      fragmentShader: LINE_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      uniforms: {
        uColor: { value: new Color(0xfbbf24) },
        uOpacity: { value: 0.56 },
        uSubHorizonVis: { value: 0.32 },
        uGapStrength: { value: 1 },
        uBortleFactor: { value: 0.125 }
      }
    });

    this.chineseMaterial = new ShaderMaterial({
      vertexShader: LINE_VERTEX_SHADER,
      fragmentShader: LINE_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      uniforms: {
        uColor: { value: new Color(0x2dd4bf) },
        uOpacity: { value: 0.54 },
        uSubHorizonVis: { value: 0.32 },
        uGapStrength: { value: 1 },
        uBortleFactor: { value: 0.125 }
      }
    });

    this.classicalMaterial = new ShaderMaterial({
      vertexShader: LINE_VERTEX_SHADER,
      fragmentShader: LINE_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      uniforms: {
        uColor: { value: new Color(0xc4b5fd) },
        uOpacity: { value: 0.52 },
        uSubHorizonVis: { value: 0.32 },
        uGapStrength: { value: 1 },
        uBortleFactor: { value: 0.125 }
      }
    });

    const buildCultureMesh = (items: readonly CultureAsterism[], mat: ShaderMaterial): LineSegments => {
      const segs: [CartesianVec3, CartesianVec3][] = [];
      for (const item of items) {
        for (const seg of item.segments) segs.push(seg);
      }
      const mesh = new LineSegments(buildSegmentGeometry(segs, CONSTELLATION_RADIUS), mat);
      mesh.visible = false;
      this.group.add(mesh);
      return mesh;
    };

    this.nakshatraLines = buildCultureMesh(INDIAN_NAKSHATRAS, this.nakshatraMaterial);
    this.chineseLines = buildCultureMesh(CHINESE_MANSIONS, this.chineseMaterial);
    this.classicalLines = buildCultureMesh(CLASSICAL_GREEK_ASTERISMS, this.classicalMaterial);

    this.boundaryMaterial = new LineDashedMaterial({
      color: 0x94a3b8,
      dashSize: 1.1,
      gapSize: 0.85,
      transparent: true,
      opacity: 0.48,
      depthWrite: false
    });
  }

  public setConstellations(items: readonly ConstellationCatalogItem[]): Group {
    this.clearBaseGeometry();
    this.catalog = items;

    const allSegments: [CartesianVec3, CartesianVec3][] = [];
    for (const item of items) {
      for (const seg of item.segments) allSegments.push(seg);
    }

    this.geometry = buildSegmentGeometry(allSegments, CONSTELLATION_RADIUS);
    this.lines = new LineSegments(this.geometry, this.material);
    this.group.add(this.lines);

    const artGeo = buildArtworkGeometry(items);
    this.artMesh = new Mesh(artGeo, this.artMaterial);
    this.artMesh.visible = this.artVisible;
    this.artMesh.renderOrder = -1;
    this.group.add(this.artMesh);

    this.rebuildSelectionHighlight();
    return this.group;
  }

  public setArtVisible(visible: boolean): void {
    this.artVisible = visible;
    if (this.artMesh) {
      this.artMesh.visible = visible;
    }
  }

  public setSelectedConstellation(name: string | null): void {
    const normalized = name?.trim() ?? null;
    if (this.selectedName === normalized) return;
    this.selectedName = normalized;
    this.rebuildSelectionHighlight();
  }

  public setSkyCulture(culture: SkyCultureMode): void {
    this.skyCulture = culture;
  }

  public update(
    visible: boolean,
    daylightFade: number,
    nightMode: boolean,
    subHorizonVis = 0.32,
    bortleFactor = 0.125
  ): void {
    const hasSelection = this.selectedName !== null;
    const showWestern = visible && (this.skyCulture === "western" || this.skyCulture === "both");
    const showNakshatras = visible && (this.skyCulture === "nakshatras" || this.skyCulture === "both");
    const showChinese = visible && this.skyCulture === "chinese";
    const showClassical = visible && this.skyCulture === "classical";

    if (this.lines) this.lines.visible = showWestern;
    if (this.artMesh) this.artMesh.visible = this.artVisible && showWestern;
    if (this.nakshatraLines) this.nakshatraLines.visible = showNakshatras;
    if (this.chineseLines) this.chineseLines.visible = showChinese;
    if (this.classicalLines) this.classicalLines.visible = showClassical;
    if (this.selectedLines) this.selectedLines.visible = hasSelection && showWestern;
    if (this.selectedBoundary) this.selectedBoundary.visible = hasSelection && showWestern;

    const baseOpacity = (hasSelection ? 0.24 : 0.42) * (1 - bortleFactor * 0.22);
    const colorUniform = this.material.uniforms["uColor"];
    if (colorUniform?.value instanceof Color) {
      colorUniform.value.setHex(nightMode ? 0xef4444 : 0x38bdf8);
    }
    if (this.material.uniforms["uOpacity"]) {
      this.material.uniforms["uOpacity"].value = Math.max(
        0.05,
        baseOpacity * (1 - daylightFade * 0.85)
      );
    }
    if (this.material.uniforms["uSubHorizonVis"]) {
      this.material.uniforms["uSubHorizonVis"].value = subHorizonVis;
    }
    if (this.material.uniforms["uBortleFactor"]) {
      this.material.uniforms["uBortleFactor"].value = bortleFactor;
    }

    const nakColor = this.nakshatraMaterial.uniforms["uColor"];
    if (nakColor?.value instanceof Color) {
      nakColor.value.setHex(nightMode ? 0xf87171 : 0xfbbf24);
    }
    if (this.nakshatraMaterial.uniforms["uOpacity"]) {
      this.nakshatraMaterial.uniforms["uOpacity"].value = Math.max(
        0.08,
        0.54 * (1 - bortleFactor * 0.20) * (1 - daylightFade * 0.82)
      );
    }
    if (this.nakshatraMaterial.uniforms["uSubHorizonVis"]) {
      this.nakshatraMaterial.uniforms["uSubHorizonVis"].value = subHorizonVis;
    }
    if (this.nakshatraMaterial.uniforms["uBortleFactor"]) {
      this.nakshatraMaterial.uniforms["uBortleFactor"].value = bortleFactor;
    }

    const syncAltCulture = (mat: ShaderMaterial, dayHex: number): void => {
      const col = mat.uniforms["uColor"];
      if (col?.value instanceof Color) col.value.setHex(nightMode ? 0xf87171 : dayHex);
      if (mat.uniforms["uOpacity"]) mat.uniforms["uOpacity"].value = Math.max(0.08, 0.54 * (1 - bortleFactor * 0.20) * (1 - daylightFade * 0.82));
      if (mat.uniforms["uSubHorizonVis"]) mat.uniforms["uSubHorizonVis"].value = subHorizonVis;
      if (mat.uniforms["uBortleFactor"]) mat.uniforms["uBortleFactor"].value = bortleFactor;
    };
    syncAltCulture(this.chineseMaterial, 0x2dd4bf);
    syncAltCulture(this.classicalMaterial, 0xc4b5fd);

    const selColor = this.selectedLineMaterial.uniforms["uColor"];
    if (selColor?.value instanceof Color) {
      selColor.value.setHex(nightMode ? 0xfca5a5 : 0xe0f2fe);
    }
    if (this.selectedLineMaterial.uniforms["uOpacity"]) {
      this.selectedLineMaterial.uniforms["uOpacity"].value = Math.max(
        0.2,
        0.92 * (1 - daylightFade * 0.72)
      );
    }
    if (this.selectedLineMaterial.uniforms["uSubHorizonVis"]) {
      this.selectedLineMaterial.uniforms["uSubHorizonVis"].value = Math.max(0.42, subHorizonVis);
    }
    if (this.selectedLineMaterial.uniforms["uBortleFactor"]) {
      this.selectedLineMaterial.uniforms["uBortleFactor"].value = bortleFactor * 0.5;
    }
    if (this.artMaterial.uniforms["uBortleFactor"]) {
      this.artMaterial.uniforms["uBortleFactor"].value = bortleFactor;
    }
    this.boundaryMaterial.color.setHex(nightMode ? 0xef4444 : 0x94a3b8);
    this.boundaryMaterial.opacity = Math.max(0.14, 0.52 * (1 - daylightFade * 0.72));
    if (this.artMaterial.uniforms["uOpacity"]) {
      this.artMaterial.uniforms["uOpacity"].value = Math.max(0.02, 0.14 * (1 - daylightFade * 0.9));
    }
    if (this.artMaterial.uniforms["uSubHorizonVis"]) {
      this.artMaterial.uniforms["uSubHorizonVis"].value = subHorizonVis;
    }
  }

  public dispose(): void {
    this.clearBaseGeometry();
    this.clearSelectionHighlight();
    for (const altMesh of [this.nakshatraLines, this.chineseLines, this.classicalLines]) {
      if (altMesh) {
        this.group.remove(altMesh);
        altMesh.geometry.dispose();
      }
    }
    this.nakshatraLines = null;
    this.chineseLines = null;
    this.classicalLines = null;
    this.material.dispose();
    this.artMaterial.dispose();
    this.nakshatraMaterial.dispose();
    this.chineseMaterial.dispose();
    this.classicalMaterial.dispose();
    this.selectedLineMaterial.dispose();
    this.boundaryMaterial.dispose();
  }

  private clearBaseGeometry(): void {
    if (this.lines) {
      this.group.remove(this.lines);
      this.lines = null;
    }
    if (this.artMesh) {
      this.group.remove(this.artMesh);
      this.artMesh.geometry.dispose();
      this.artMesh = null;
    }
    this.geometry?.dispose();
    this.geometry = null;
  }

  private clearSelectionHighlight(): void {
    if (this.selectedLines) {
      this.group.remove(this.selectedLines);
      this.selectedLines.geometry.dispose();
      this.selectedLines = null;
    }
    if (this.selectedBoundary) {
      this.group.remove(this.selectedBoundary);
      this.selectedBoundary.geometry.dispose();
      this.selectedBoundary = null;
    }
  }

  private rebuildSelectionHighlight(): void {
    this.clearSelectionHighlight();
    if (!this.selectedName) return;

    const match = this.catalog.find(
      (item) => item.name.toLowerCase() === this.selectedName?.toLowerCase()
    );
    if (!match) return;

    const lineGeo = buildSegmentGeometry(match.segments, CONSTELLATION_RADIUS);
    this.selectedLines = new LineSegments(lineGeo, this.selectedLineMaterial);
    this.selectedLines.renderOrder = 3;
    this.group.add(this.selectedLines);

    if (match.boundarySegments && match.boundarySegments.length > 0) {
      const boundGeo = buildSegmentGeometry(match.boundarySegments, BOUNDARY_RADIUS);
      this.selectedBoundary = new LineSegments(boundGeo, this.boundaryMaterial);
      this.selectedBoundary.computeLineDistances();
      this.selectedBoundary.renderOrder = 3;
      this.group.add(this.selectedBoundary);
    }
  }
}
