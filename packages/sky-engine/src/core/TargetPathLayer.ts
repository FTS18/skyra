import type { TargetPathPoint } from "@skyra/astro-core";
import {
  BufferAttribute,
  BufferGeometry,
  Group,
  Line,
  LineBasicMaterial,
  Points,
  PointsMaterial
} from "three";

const PATH_RADIUS = 97.4;

/**
 * Renders a 24h diurnal trajectory arc and 2-hour interval markers for the active sky target.
 */
export class TargetPathLayer {
  public readonly group = new Group();
  private line: Line<BufferGeometry, LineBasicMaterial> | null = null;
  private ticks: Points<BufferGeometry, PointsMaterial> | null = null;
  private readonly lineMaterial: LineBasicMaterial;
  private readonly ticksMaterial: PointsMaterial;

  public constructor() {
    this.lineMaterial = new LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.85,
      depthWrite: false
    });
    this.ticksMaterial = new PointsMaterial({
      vertexColors: true,
      size: 1.35,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.92,
      depthWrite: false
    });
    this.group.renderOrder = 9;
  }

  public setPath(
    points: readonly TargetPathPoint[],
    accent: "solar" | "deep" = "deep",
    nightMode = false
  ): void {
    this.clear();
    if (points.length < 2) return;

    const coords = new Float32Array(points.length * 3);
    const colors = new Float32Array(points.length * 3);

    const litRgb = nightMode
      ? [0.96, 0.34, 0.34]
      : accent === "solar"
        ? [0.98, 0.75, 0.16]
        : [0.22, 0.75, 0.98];
    const dimRgb = nightMode ? [0.30, 0.09, 0.09] : [0.22, 0.32, 0.44];

    const tickPositions: number[] = [];
    const tickColors: number[] = [];

    for (let i = 0; i < points.length; i += 1) {
      const pt = points[i];
      if (!pt) continue;
      const x = pt.unitHorizontal.x * PATH_RADIUS;
      const y = pt.unitHorizontal.y * PATH_RADIUS;
      const z = pt.unitHorizontal.z * PATH_RADIUS;
      coords[i * 3] = x;
      coords[i * 3 + 1] = y;
      coords[i * 3 + 2] = z;

      const rgb = pt.aboveHorizon ? litRgb : dimRgb;
      colors[i * 3] = rgb[0] ?? 0.22;
      colors[i * 3 + 1] = rgb[1] ?? 0.75;
      colors[i * 3 + 2] = rgb[2] ?? 0.98;

      if (Math.abs(pt.offsetHours) > 0.01 && Math.abs(pt.offsetHours % 2) < 0.01 && pt.aboveHorizon) {
        tickPositions.push(x, y, z);
        tickColors.push(rgb[0] ?? 0.22, rgb[1] ?? 0.75, rgb[2] ?? 0.98);
      }
    }

    const lineGeo = new BufferGeometry();
    lineGeo.setAttribute("position", new BufferAttribute(coords, 3));
    lineGeo.setAttribute("color", new BufferAttribute(colors, 3));
    this.line = new Line(lineGeo, this.lineMaterial);
    this.group.add(this.line);

    if (tickPositions.length > 0) {
      const tickGeo = new BufferGeometry();
      tickGeo.setAttribute("position", new BufferAttribute(new Float32Array(tickPositions), 3));
      tickGeo.setAttribute("color", new BufferAttribute(new Float32Array(tickColors), 3));
      this.ticks = new Points(tickGeo, this.ticksMaterial);
      this.group.add(this.ticks);
    }
  }

  public clear(): void {
    if (this.line) {
      this.group.remove(this.line);
      this.line.geometry.dispose();
      this.line = null;
    }
    if (this.ticks) {
      this.group.remove(this.ticks);
      this.ticks.geometry.dispose();
      this.ticks = null;
    }
  }

  public dispose(): void {
    this.clear();
    this.lineMaterial.dispose();
    this.ticksMaterial.dispose();
  }
}
