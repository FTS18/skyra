import {
  BufferAttribute,
  BufferGeometry,
  Color,
  Group,
  LineDashedMaterial,
  LineSegments,
  ShaderMaterial
} from "three";
import type { CartesianVec3 } from "@skyra/astro-core";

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
varying float vWorldAltitude;

void main() {
  vec4 worldPos = modelMatrix * vec4(position, 1.0);
  vWorldAltitude = normalize(worldPos.xyz).y;
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

const LINE_FRAGMENT_SHADER = `
uniform vec3 uColor;
uniform float uOpacity;
uniform float uHorizonClip;

varying float vWorldAltitude;

void main() {
  float horizonMask = uHorizonClip > 0.5 ? smoothstep(0.014, 0.055, vWorldAltitude) : 1.0;
  if (horizonMask <= 0.01) discard;
  gl_FragColor = vec4(uColor, uOpacity * horizonMask);
}
`;

function buildSegmentGeometry(
  segments: readonly [CartesianVec3, CartesianVec3][],
  radius: number
): BufferGeometry {
  const positions = new Float32Array(segments.length * 6);
  let offset = 0;
  for (const [a, b] of segments) {
    positions[offset] = a.x * radius;
    positions[offset + 1] = a.y * radius;
    positions[offset + 2] = a.z * radius;
    positions[offset + 3] = b.x * radius;
    positions[offset + 4] = b.y * radius;
    positions[offset + 5] = b.z * radius;
    offset += 6;
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(positions, 3));
  return geometry;
}

export class ConstellationLayer {
  public readonly group = new Group();
  public lines: LineSegments | null = null;
  private geometry: BufferGeometry | null = null;
  private selectedLines: LineSegments | null = null;
  private selectedBoundary: LineSegments | null = null;
  private catalog: readonly ConstellationCatalogItem[] = [];
  private selectedName: string | null = null;

  private readonly material: ShaderMaterial;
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
        uHorizonClip: { value: 0 }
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
        uHorizonClip: { value: 0 }
      }
    });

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

  public update(
    visible: boolean,
    daylightFade: number,
    nightMode: boolean,
    horizonClip = false
  ): void {
    const hasSelection = this.selectedName !== null;
    if (this.lines) {
      this.lines.visible = visible;
    }
    if (this.selectedLines) {
      this.selectedLines.visible = hasSelection;
    }
    if (this.selectedBoundary) {
      this.selectedBoundary.visible = hasSelection;
    }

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
    this.material.dispose();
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
