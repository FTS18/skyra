import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Group,
  Line,
  LineBasicMaterial,
  LineLoop,
  LineSegments,
  Sprite,
  SpriteMaterial
} from "three";
import { horizontalToUnitCartesian } from "@skyra/astro-core";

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
    ctx.fillStyle = spec.isPrimaryNorth ? "#e27d75" : isCardinal ? "#d26c66" : "rgba(210, 108, 102, 0.68)";
    ctx.beginPath();
    ctx.arc(64, 28, isCardinal ? 5.2 : 3.6, 0, Math.PI * 2);
    ctx.fill();

    ctx.font = isCardinal
      ? "700 62px ui-sans-serif, system-ui, sans-serif"
      : "500 40px ui-sans-serif, system-ui, sans-serif";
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
  const pos = horizontalToUnitCartesian(isCardinal ? -1.4 : -0.8, spec.azimuthDeg);
  sprite.position.set(pos.x * GRID_RADIUS, pos.y * GRID_RADIUS, pos.z * GRID_RADIUS);
  const scale = isCardinal ? 11.2 : 6.8;
  sprite.scale.set(scale, scale, 1);
  return sprite;
}

export class HorizonOverlay {
  public readonly group = new Group();
  private readonly gridLinesGroup = new Group();
  private readonly fineGridGroup = new Group();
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

    this.group.add(this.gridLinesGroup);
    this.group.add(this.fineGridGroup);
  }

  public setState(gridVisible: boolean, nightMode: boolean, fovDeg = 70): void {
    this.gridLinesGroup.visible = gridVisible;
    this.fineGridGroup.visible = gridVisible && fovDeg < 22;
    for (const entry of this.gridMaterials) {
      if (entry.isHorizon) {
        entry.mat.color.setHex(nightMode ? 0xdc2626 : 0x38bdf8);
        entry.mat.opacity = 0.44;
      } else {
        entry.mat.color.setHex(nightMode ? 0x991b1b : 0x64748b);
      }
    }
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
