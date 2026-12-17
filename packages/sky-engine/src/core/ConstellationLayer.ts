import {
  BufferAttribute,
  BufferGeometry,
  Color,
  Group,
  LineDashedMaterial,
  LineSegments,
  ShaderMaterial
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
uniform float uHorizonClip;
uniform float uGapStrength;

varying float vWorldAltitude;
varying float vSegT;

void main() {
  float horizonMask = uHorizonClip > 0.5 ? smoothstep(0.014, 0.055, vWorldAltitude) : 1.0;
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

  public constructor() {
    this.material = new ShaderMaterial({
      vertexShader: LINE_VERTEX_SHADER,
      fragmentShader: LINE_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      uniforms: {
        uColor: { value: new Color(0x38bdf8) },
        uOpacity: { value: 0.24 },
        uHorizonClip: { value: 0 },
        uGapStrength: { value: 1 }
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
        uHorizonClip: { value: 0 },
        uGapStrength: { value: 1 }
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
        uHorizonClip: { value: 0 },
        uGapStrength: { value: 1 }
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
        uHorizonClip: { value: 0 },
        uGapStrength: { value: 1 }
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
        uHorizonClip: { value: 0 },
        uGapStrength: { value: 1 }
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
    this.rebuildSelectionHighlight();
    return this.group;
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
    horizonClip = false
  ): void {
    const hasSelection = this.selectedName !== null;
    const showWestern = visible && (this.skyCulture === "western" || this.skyCulture === "both");
    const showNakshatras = visible && (this.skyCulture === "nakshatras" || this.skyCulture === "both");
    const showChinese = visible && this.skyCulture === "chinese";
    const showClassical = visible && this.skyCulture === "classical";

    if (this.lines) this.lines.visible = showWestern;
    if (this.nakshatraLines) this.nakshatraLines.visible = showNakshatras;
    if (this.chineseLines) this.chineseLines.visible = showChinese;
    if (this.classicalLines) this.classicalLines.visible = showClassical;
    if (this.selectedLines) this.selectedLines.visible = hasSelection && showWestern;
    if (this.selectedBoundary) this.selectedBoundary.visible = hasSelection && showWestern;

    const baseOpacity = hasSelection ? 0.24 : 0.42;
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
    if (this.material.uniforms["uHorizonClip"]) {
      this.material.uniforms["uHorizonClip"].value = horizonClip ? 1 : 0;
    }

    const nakColor = this.nakshatraMaterial.uniforms["uColor"];
    if (nakColor?.value instanceof Color) {
      nakColor.value.setHex(nightMode ? 0xf87171 : 0xfbbf24);
    }
    if (this.nakshatraMaterial.uniforms["uOpacity"]) {
      this.nakshatraMaterial.uniforms["uOpacity"].value = Math.max(
        0.08,
        0.54 * (1 - daylightFade * 0.82)
      );
    }
    if (this.nakshatraMaterial.uniforms["uHorizonClip"]) {
      this.nakshatraMaterial.uniforms["uHorizonClip"].value = horizonClip ? 1 : 0;
    }

    const syncAltCulture = (mat: ShaderMaterial, dayHex: number): void => {
      const col = mat.uniforms["uColor"];
      if (col?.value instanceof Color) col.value.setHex(nightMode ? 0xf87171 : dayHex);
      if (mat.uniforms["uOpacity"]) mat.uniforms["uOpacity"].value = Math.max(0.08, 0.54 * (1 - daylightFade * 0.82));
      if (mat.uniforms["uHorizonClip"]) mat.uniforms["uHorizonClip"].value = horizonClip ? 1 : 0;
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
    this.boundaryMaterial.color.setHex(nightMode ? 0xef4444 : 0x94a3b8);
    this.boundaryMaterial.opacity = Math.max(0.14, 0.52 * (1 - daylightFade * 0.72));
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
