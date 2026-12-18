import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  Group,
  Line,
  LineBasicMaterial,
  LineLoop,
  LineSegments,
  type Quaternion,
  ShaderMaterial,
  Sprite,
  SpriteMaterial
} from "three";
import { horizontalToUnitCartesian, raDecToUnitCartesian } from "@skyra/astro-core";

const EQ_LINE_VERTEX_SHADER = `
varying float vWorldAlt;

void main() {
  vec4 worldPos = modelMatrix * vec4(position, 1.0);
  vWorldAlt = normalize(worldPos.xyz).y;
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

const EQ_LINE_FRAGMENT_SHADER = `
uniform vec3 uColor;
uniform float uOpacity;
uniform float uSubHorizonVis;

varying float vWorldAlt;

void main() {
  float mask = mix(uSubHorizonVis, 1.0, smoothstep(-0.01, 0.04, vWorldAlt));
  float alpha = uOpacity * mask;
  if (alpha <= 0.005) discard;
  gl_FragColor = vec4(uColor, alpha);
}
`;

function createEqLineMaterial(color: number, opacity: number): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader: EQ_LINE_VERTEX_SHADER,
    fragmentShader: EQ_LINE_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    uniforms: {
      uColor: { value: new Color(color) },
      uOpacity: { value: opacity },
      uSubHorizonVis: { value: 0.32 }
    }
  });
}

export type GridMode = "off" | "altaz" | "equatorial" | "both";

const GRID_RADIUS = 98;
const CIRCLE_SEGMENTS = 128;

interface CompassSpec {
  readonly label: string;
  readonly azimuthDeg: number;
  readonly isPrimaryNorth?: boolean;
}

const COMPASS_POINTS: readonly CompassSpec[] = [
  { label: "N", azimuthDeg: 0, isPrimaryNorth: true },
  { label: "NE", azimuthDeg: 45 },
  { label: "E", azimuthDeg: 90 },
  { label: "SE", azimuthDeg: 135 },
  { label: "S", azimuthDeg: 180 },
  { label: "SW", azimuthDeg: 225 },
  { label: "W", azimuthDeg: 270 },
  { label: "NW", azimuthDeg: 315 }
];

const ALTITUDE_RINGS = [
  { alt: 0, opacity: 0.18, isHorizon: true },
  { alt: 15, opacity: 0.22, isHorizon: false },
  { alt: 30, opacity: 0.28, isHorizon: false },
  { alt: 45, opacity: 0.22, isHorizon: false },
  { alt: 60, opacity: 0.28, isHorizon: false },
  { alt: 75, opacity: 0.20, isHorizon: false }
] as const;

function createHorizonAzimuthTicks(): LineSegments {
  const stepDeg = 5;
  const count = 360 / stepDeg;
  const positions = new Float32Array(count * 6);
  for (let i = 0; i < count; i += 1) {
    const azDeg = i * stepDeg;
    const isMajor = azDeg % 45 === 0;
    const isMedium = azDeg % 15 === 0;
    const topAlt = isMajor ? 1.15 : isMedium ? 0.72 : 0.38;
    const p0 = horizontalToUnitCartesian(-0.05, azDeg);
    const p1 = horizontalToUnitCartesian(topAlt, azDeg);
    const offset = i * 6;
    positions[offset] = p0.x * GRID_RADIUS;
    positions[offset + 1] = p0.y * GRID_RADIUS;
    positions[offset + 2] = p0.z * GRID_RADIUS;
    positions[offset + 3] = p1.x * GRID_RADIUS;
    positions[offset + 4] = p1.y * GRID_RADIUS;
    positions[offset + 5] = p1.z * GRID_RADIUS;
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(positions, 3));
  const material = new LineBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.36 });
  const segments = new LineSegments(geometry, material);
  segments.renderOrder = 10;
  return segments;
}

function createAltitudeRing(altitudeDeg: number, opacity: number, color: number): LineLoop {
  const positions = new Float32Array(CIRCLE_SEGMENTS * 3);
  for (let i = 0; i < CIRCLE_SEGMENTS; i += 1) {
    const azDeg = (i / CIRCLE_SEGMENTS) * 360;
    const v = horizontalToUnitCartesian(altitudeDeg, azDeg);
    positions[i * 3] = v.x * GRID_RADIUS;
    positions[i * 3 + 1] = v.y * GRID_RADIUS;
    positions[i * 3 + 2] = v.z * GRID_RADIUS;
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(positions, 3));
  const material = new LineBasicMaterial({ color, transparent: true, opacity });
  return new LineLoop(geometry, material);
}

function createAzimuthArc(azimuthDeg: number, opacity: number, sign: 1 | -1 = 1): Line {
  const steps = 48;
  const positions = new Float32Array((steps + 1) * 3);
  for (let i = 0; i <= steps; i += 1) {
    const altDeg = (i / steps) * 90 * sign;
    const v = horizontalToUnitCartesian(altDeg, azimuthDeg);
    positions[i * 3] = v.x * GRID_RADIUS;
    positions[i * 3 + 1] = v.y * GRID_RADIUS;
    positions[i * 3 + 2] = v.z * GRID_RADIUS;
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(positions, 3));
  const material = new LineBasicMaterial({ color: 0x64748b, transparent: true, opacity });
  return new Line(geometry, material);
}

function createCompassSprite(spec: CompassSpec): Sprite {
  const isCardinal = spec.azimuthDeg % 90 === 0;
  const canvas = document.createElement("canvas");
  canvas.width = 160;
  canvas.height = 160;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const pillW = isCardinal ? 64 : 68;
    const pillH = isCardinal ? 54 : 42;
    const pillX = (160 - pillW) * 0.5;
    const pillY = (160 - pillH) * 0.5 - 6;

    ctx.fillStyle = "rgba(6, 11, 24, 0.82)";
    ctx.strokeStyle = spec.isPrimaryNorth
      ? "rgba(248, 113, 113, 0.65)"
      : isCardinal
        ? "rgba(148, 163, 184, 0.45)"
        : "rgba(148, 163, 184, 0.25)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(pillX, pillY, pillW, pillH, 16);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = spec.isPrimaryNorth
      ? "#fca5a5"
      : isCardinal
        ? "#f8fafc"
        : "rgba(226, 232, 240, 0.84)";
    ctx.font = isCardinal
      ? "700 40px ui-sans-serif, system-ui, sans-serif"
      : "600 26px ui-sans-serif, system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(spec.label, 80, pillY + pillH * 0.5 + 1);

    ctx.beginPath();
    ctx.arc(80, 128, isCardinal ? 4.5 : 3.2, 0, Math.PI * 2);
    ctx.fill();
  }

  const texture = new CanvasTexture(canvas);
  const material = new SpriteMaterial({ map: texture, transparent: true, depthTest: false });
  const sprite = new Sprite(material);
  sprite.renderOrder = 12;
  const pos = horizontalToUnitCartesian(isCardinal ? 2.1 : 1.6, spec.azimuthDeg);
  sprite.position.set(pos.x * GRID_RADIUS, pos.y * GRID_RADIUS, pos.z * GRID_RADIUS);
  const scale = isCardinal ? 11.4 : 8.2;
  sprite.scale.set(scale, scale, 1);
  return sprite;
}

function createDecRing(decDeg: number, opacity: number, color: number): LineLoop {
  const positions = new Float32Array(CIRCLE_SEGMENTS * 3);
  for (let i = 0; i < CIRCLE_SEGMENTS; i += 1) {
    const raHours = (i / CIRCLE_SEGMENTS) * 24;
    const v = raDecToUnitCartesian(raHours, decDeg);
    positions[i * 3] = v.x * GRID_RADIUS;
    positions[i * 3 + 1] = v.y * GRID_RADIUS;
    positions[i * 3 + 2] = v.z * GRID_RADIUS;
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(positions, 3));
  const material = createEqLineMaterial(color, opacity);
  return new LineLoop(geometry, material);
}

function createRaHourArc(raHours: number, opacity: number): Line {
  const steps = 60;
  const positions = new Float32Array((steps + 1) * 3);
  for (let i = 0; i <= steps; i += 1) {
    const decDeg = -80 + (i / steps) * 160;
    const v = raDecToUnitCartesian(raHours, decDeg);
    positions[i * 3] = v.x * GRID_RADIUS;
    positions[i * 3 + 1] = v.y * GRID_RADIUS;
    positions[i * 3 + 2] = v.z * GRID_RADIUS;
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(positions, 3));
  const material = createEqLineMaterial(0x38bdf8, opacity);
  return new Line(geometry, material);
}

function createMeridianArc(sign: 1 | -1 = 1): Line {
  const steps = 90;
  const positions = new Float32Array((steps + 1) * 3);
  for (let i = 0; i <= steps; i += 1) {
    const thetaDeg = (i / steps) * 180;
    const altDeg = (90 - Math.abs(90 - thetaDeg)) * sign;
    const azDeg = thetaDeg <= 90 ? 0 : 180;
    const v = horizontalToUnitCartesian(altDeg, azDeg);
    positions[i * 3] = v.x * (GRID_RADIUS + 0.15);
    positions[i * 3 + 1] = v.y * (GRID_RADIUS + 0.15);
    positions[i * 3 + 2] = v.z * (GRID_RADIUS + 0.15);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(positions, 3));
  const material = new LineBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.48 });
  const line = new Line(geometry, material);
  line.renderOrder = sign > 0 ? 11 : 3;
  return line;
}

export class HorizonOverlay {
  public readonly group = new Group();
  private readonly gridLinesGroup = new Group();
  private readonly fineGridGroup = new Group();
  private readonly subGridLinesGroup = new Group();
  private readonly subFineGridGroup = new Group();
  private readonly equatorialGroup = new Group();
  private readonly meridianLine: Line;
  private readonly subMeridianLine: Line;
  private readonly eqMaterials: Array<{ mat: ShaderMaterial; isEquator: boolean }> = [];
  private readonly gridMaterials: Array<{ mat: LineBasicMaterial; isHorizon: boolean }> = [];
  private readonly subGridMaterials: Array<{ mat: LineBasicMaterial; baseOpacity: number }> = [];
  private readonly compassSprites: Array<{ sprite: Sprite; isNorth: boolean }> = [];
  private readonly disposables: Array<() => void> = [];

  public constructor() {
    for (const ringSpec of ALTITUDE_RINGS) {
      const ring = createAltitudeRing(
        ringSpec.alt,
        ringSpec.opacity,
        ringSpec.isHorizon ? 0x38bdf8 : 0x64748b
      );
      const mat = ring.material as LineBasicMaterial;
      ring.renderOrder = 10;
      this.gridLinesGroup.add(ring);
      this.gridMaterials.push({ mat, isHorizon: ringSpec.isHorizon });
      this.disposables.push(() => {
        ring.geometry.dispose();
        mat.dispose();
      });
    }

    for (let az = 0; az < 360; az += 30) {
      const isCardinal = az % 90 === 0;
      const arc = createAzimuthArc(az, isCardinal ? 0.30 : 0.18);
      const mat = arc.material as LineBasicMaterial;
      this.gridLinesGroup.add(arc);
      this.gridMaterials.push({ mat, isHorizon: false });
      this.disposables.push(() => {
        arc.geometry.dispose();
        mat.dispose();
      });
    }

    for (let alt = 5; alt < 90; alt += 5) {
      if (alt % 15 === 0) continue;
      const ring = createAltitudeRing(alt, 0.14, 0x64748b);
      const mat = ring.material as LineBasicMaterial;
      this.fineGridGroup.add(ring);
      this.gridMaterials.push({ mat, isHorizon: false });
      this.disposables.push(() => {
        ring.geometry.dispose();
        mat.dispose();
      });
    }

    for (let az = 10; az < 360; az += 10) {
      if (az % 30 === 0) continue;
      const arc = createAzimuthArc(az, 0.12);
      const mat = arc.material as LineBasicMaterial;
      this.fineGridGroup.add(arc);
      this.gridMaterials.push({ mat, isHorizon: false });
      this.disposables.push(() => {
        arc.geometry.dispose();
        mat.dispose();
      });
    }

    for (const ringSpec of ALTITUDE_RINGS) {
      if (ringSpec.isHorizon) continue;
      const ring = createAltitudeRing(-ringSpec.alt, ringSpec.opacity, 0x64748b);
      const mat = ring.material as LineBasicMaterial;
      ring.renderOrder = 3;
      this.subGridLinesGroup.add(ring);
      this.subGridMaterials.push({ mat, baseOpacity: ringSpec.opacity });
      this.disposables.push(() => {
        ring.geometry.dispose();
        mat.dispose();
      });
    }

    for (let az = 0; az < 360; az += 30) {
      const baseOpacity = az % 90 === 0 ? 0.28 : 0.16;
      const arc = createAzimuthArc(az, baseOpacity, -1);
      const mat = arc.material as LineBasicMaterial;
      arc.renderOrder = 3;
      this.subGridLinesGroup.add(arc);
      this.subGridMaterials.push({ mat, baseOpacity });
      this.disposables.push(() => {
        arc.geometry.dispose();
        mat.dispose();
      });
    }

    for (let alt = 5; alt < 90; alt += 5) {
      if (alt % 15 === 0) continue;
      const ring = createAltitudeRing(-alt, 0.12, 0x64748b);
      const mat = ring.material as LineBasicMaterial;
      ring.renderOrder = 3;
      this.subFineGridGroup.add(ring);
      this.subGridMaterials.push({ mat, baseOpacity: 0.12 });
      this.disposables.push(() => {
        ring.geometry.dispose();
        mat.dispose();
      });
    }

    for (let az = 10; az < 360; az += 10) {
      if (az % 30 === 0) continue;
      const arc = createAzimuthArc(az, 0.1, -1);
      const mat = arc.material as LineBasicMaterial;
      arc.renderOrder = 3;
      this.subFineGridGroup.add(arc);
      this.subGridMaterials.push({ mat, baseOpacity: 0.1 });
      this.disposables.push(() => {
        arc.geometry.dispose();
        mat.dispose();
      });
    }

    for (const spec of COMPASS_POINTS) {
      const sprite = createCompassSprite(spec);
      this.group.add(sprite);
      this.compassSprites.push({ sprite, isNorth: Boolean(spec.isPrimaryNorth) });
      this.disposables.push(() => {
        sprite.material.map?.dispose();
        sprite.material.dispose();
      });
    }

    const horizonTicks = createHorizonAzimuthTicks();
    const ticksMat = horizonTicks.material as LineBasicMaterial;
    this.gridLinesGroup.add(horizonTicks);
    this.gridMaterials.push({ mat: ticksMat, isHorizon: true });
    this.disposables.push(() => {
      horizonTicks.geometry.dispose();
      ticksMat.dispose();
    });

    for (const dec of [-60, -30, 0, 30, 60]) {
      const isEquator = dec === 0;
      const ring = createDecRing(dec, isEquator ? 0.34 : 0.18, isEquator ? 0x38bdf8 : 0x0284c7);
      const mat = ring.material as ShaderMaterial;
      ring.renderOrder = 10;
      this.equatorialGroup.add(ring);
      this.eqMaterials.push({ mat, isEquator });
      this.disposables.push(() => {
        ring.geometry.dispose();
        mat.dispose();
      });
    }

    for (let ra = 0; ra < 24; ra += 2) {
      const arc = createRaHourArc(ra, ra % 6 === 0 ? 0.24 : 0.14);
      const mat = arc.material as ShaderMaterial;
      arc.renderOrder = 10;
      this.equatorialGroup.add(arc);
      this.eqMaterials.push({ mat, isEquator: false });
      this.disposables.push(() => {
        arc.geometry.dispose();
        mat.dispose();
      });
    }

    this.meridianLine = createMeridianArc(1);
    this.disposables.push(() => {
      this.meridianLine.geometry.dispose();
      (this.meridianLine.material as LineBasicMaterial).dispose();
    });

    this.subMeridianLine = createMeridianArc(-1);
    this.disposables.push(() => {
      this.subMeridianLine.geometry.dispose();
      (this.subMeridianLine.material as LineBasicMaterial).dispose();
    });

    this.equatorialGroup.visible = false;
    this.meridianLine.visible = false;
    this.subMeridianLine.visible = false;
    this.group.add(this.gridLinesGroup);
    this.group.add(this.fineGridGroup);
    this.group.add(this.subGridLinesGroup);
    this.group.add(this.subFineGridGroup);
    this.group.add(this.equatorialGroup);
    this.group.add(this.meridianLine);
    this.group.add(this.subMeridianLine);
  }

  public setState(
    gridModeOrVisible: GridMode | boolean,
    nightMode: boolean,
    fovDeg = 70,
    skyQuat?: Quaternion,
    subHorizonVis = 0.32
  ): void {
    const mode: GridMode =
      typeof gridModeOrVisible === "boolean"
        ? gridModeOrVisible
          ? "altaz"
          : "off"
        : gridModeOrVisible;
    const showAltAz = mode === "altaz" || mode === "both";
    const showEquatorial = mode === "equatorial" || mode === "both";

    const showSubHorizonGrid = subHorizonVis > 0.05;
    this.gridLinesGroup.visible = showAltAz;
    this.fineGridGroup.visible = showAltAz && fovDeg < 22;
    this.subGridLinesGroup.visible = showAltAz && showSubHorizonGrid;
    this.subFineGridGroup.visible = showAltAz && fovDeg < 22 && showSubHorizonGrid;
    this.equatorialGroup.visible = showEquatorial;
    this.meridianLine.visible = mode !== "off";
    this.subMeridianLine.visible = mode !== "off" && showSubHorizonGrid;
    if (skyQuat) {
      this.equatorialGroup.quaternion.copy(skyQuat);
    }

    for (const entry of this.gridMaterials) {
      if (entry.isHorizon) {
        entry.mat.color.setHex(nightMode ? 0xdc2626 : 0x38bdf8);
        entry.mat.opacity = 0.44;
      } else {
        entry.mat.color.setHex(nightMode ? 0x991b1b : 0x64748b);
      }
    }
    const subGridScale = subHorizonVis > 0.8 ? 1.0 : Math.max(0.55, subHorizonVis);
    for (const entry of this.subGridMaterials) {
      entry.mat.color.setHex(nightMode ? 0x991b1b : 0x7c8ea6);
      entry.mat.opacity = Math.min(0.42, entry.baseOpacity * 1.15 * subGridScale);
    }
    (this.subMeridianLine.material as LineBasicMaterial).color.setHex(nightMode ? 0xdc2626 : 0xf59e0b);
    (this.subMeridianLine.material as LineBasicMaterial).opacity = 0.42 * subGridScale;
    for (const entry of this.eqMaterials) {
      const col = entry.mat.uniforms["uColor"];
      if (col?.value instanceof Color) {
        if (entry.isEquator) {
          col.value.setHex(nightMode ? 0xef4444 : 0x38bdf8);
        } else {
          col.value.setHex(nightMode ? 0x7f1d1d : 0x0284c7);
        }
      }
      if (entry.mat.uniforms["uSubHorizonVis"]) {
        entry.mat.uniforms["uSubHorizonVis"].value = subHorizonVis;
      }
    }
    (this.meridianLine.material as LineBasicMaterial).color.setHex(nightMode ? 0xdc2626 : 0xf59e0b);
    for (const item of this.compassSprites) {
      item.sprite.material.color.setHex(
        nightMode ? (item.isNorth ? 0xf87171 : 0xb91c1c) : 0xffffff
      );
    }
  }

  public dispose(): void {
    for (const fn of this.disposables) fn();
    this.disposables.length = 0;
  }
}
