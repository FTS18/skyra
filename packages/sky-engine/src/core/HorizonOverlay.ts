import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Group,
  Line,
  LineBasicMaterial,
  LineLoop,
  LineSegments,
  type Quaternion,
  Sprite,
  SpriteMaterial
} from "three";
import { horizontalToUnitCartesian, raDecToUnitCartesian } from "@skyra/astro-core";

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

function createAzimuthArc(azimuthDeg: number, opacity: number): Line {
  const steps = 48;
  const positions = new Float32Array((steps + 1) * 3);
  for (let i = 0; i <= steps; i += 1) {
    const altDeg = (i / steps) * 90;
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
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = spec.isPrimaryNorth
      ? "rgba(226, 125, 117, 0.88)"
      : isCardinal
        ? "rgba(210, 108, 102, 0.78)"
        : "rgba(210, 108, 102, 0.56)";
    ctx.beginPath();
    ctx.arc(64, 30, isCardinal ? 4.4 : 3.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.font = isCardinal
      ? "600 56px ui-sans-serif, system-ui, sans-serif"
      : "500 38px ui-sans-serif, system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.shadowColor = "rgba(4, 7, 15, 0.9)";
    ctx.shadowBlur = 8;
    ctx.fillText(spec.label, 64, 78);
  }

  const texture = new CanvasTexture(canvas);
  const material = new SpriteMaterial({ map: texture, transparent: true, depthTest: false });
  const sprite = new Sprite(material);
  sprite.renderOrder = 12;
  const pos = horizontalToUnitCartesian(isCardinal ? -1.35 : -0.8, spec.azimuthDeg);
  sprite.position.set(pos.x * GRID_RADIUS, pos.y * GRID_RADIUS, pos.z * GRID_RADIUS);
  const scale = isCardinal ? 9.4 : 6.0;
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
  const material = new LineBasicMaterial({ color, transparent: true, opacity });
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
  const material = new LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity });
  return new Line(geometry, material);
}

function createMeridianArc(): Line {
  const steps = 90;
  const positions = new Float32Array((steps + 1) * 3);
  for (let i = 0; i <= steps; i += 1) {
    const thetaDeg = (i / steps) * 180;
    const altDeg = 90 - Math.abs(90 - thetaDeg);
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
  line.renderOrder = 11;
  return line;
}

export class HorizonOverlay {
  public readonly group = new Group();
  private readonly gridLinesGroup = new Group();
  private readonly fineGridGroup = new Group();
  private readonly equatorialGroup = new Group();
  private readonly meridianLine: Line;
  private readonly eqMaterials: Array<{ mat: LineBasicMaterial; isEquator: boolean }> = [];
  private readonly gridMaterials: Array<{ mat: LineBasicMaterial; isHorizon: boolean }> = [];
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
      const mat = ring.material as LineBasicMaterial;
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
      const mat = arc.material as LineBasicMaterial;
      arc.renderOrder = 10;
      this.equatorialGroup.add(arc);
      this.eqMaterials.push({ mat, isEquator: false });
      this.disposables.push(() => {
        arc.geometry.dispose();
        mat.dispose();
      });
    }

    this.meridianLine = createMeridianArc();
    this.disposables.push(() => {
      this.meridianLine.geometry.dispose();
      (this.meridianLine.material as LineBasicMaterial).dispose();
    });

    this.equatorialGroup.visible = false;
    this.meridianLine.visible = false;
    this.group.add(this.gridLinesGroup);
    this.group.add(this.fineGridGroup);
    this.group.add(this.equatorialGroup);
    this.group.add(this.meridianLine);
  }

  public setState(
    gridModeOrVisible: GridMode | boolean,
    nightMode: boolean,
    fovDeg = 70,
    skyQuat?: Quaternion
  ): void {
    const mode: GridMode =
      typeof gridModeOrVisible === "boolean"
        ? gridModeOrVisible
          ? "altaz"
          : "off"
        : gridModeOrVisible;
    const showAltAz = mode === "altaz" || mode === "both";
    const showEquatorial = mode === "equatorial" || mode === "both";

    this.gridLinesGroup.visible = showAltAz;
    this.fineGridGroup.visible = showAltAz && fovDeg < 22;
    this.equatorialGroup.visible = showEquatorial;
    this.meridianLine.visible = mode !== "off";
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
    for (const entry of this.eqMaterials) {
      if (entry.isEquator) {
        entry.mat.color.setHex(nightMode ? 0xef4444 : 0x38bdf8);
      } else {
        entry.mat.color.setHex(nightMode ? 0x7f1d1d : 0x0284c7);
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
