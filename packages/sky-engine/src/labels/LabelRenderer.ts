import { Quaternion, Vector3, type PerspectiveCamera } from "three";
import {
  computeFramingMetrics,
  computeOcularMetrics,
  horizontalToUnitCartesian,
  isMeteorShowerActive,
  type CartesianVec3,
  type CometTarget,
  type FramingConfig,
  type MeteorShowerTarget,
  type SolarSystemTarget
} from "@skyra/astro-core";
import type { ConstellationCatalogItem } from "../core/ConstellationLayer.ts";
import type { DsoCatalogItem } from "../core/DsoLayer.ts";
import type { SatelliteVisibleEntry } from "../workers/satelliteProtocol.ts";

export interface NamedStarEntry {
  readonly id: number;
  readonly name: string;
  readonly magnitude: number;
  readonly unitPosition: CartesianVec3;
}

interface ConstellationHitBox {
  readonly name: string;
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
}

interface PlacedBox {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

const MAX_PLACED_LABELS = 92;
const SKY_RADIUS = 100;
const RETICLE_RADIUS = 14;
const RETICLE_PADDING = 20;
const LABEL_PAD_X = 12;
const LABEL_PAD_Y = 7;
const GRID_ALT_STEPS = [15, 30, 45, 60, 75] as const;
const GRID_CARDINAL_AZS = [0, 90, 180, 270] as const;

export class LabelRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly scratchVec = new Vector3();
  private readonly identityQuat = new Quaternion();
  private readonly seenNames = new Set<string>();
  private readonly constellationHitBoxes: ConstellationHitBox[] = [];
  private readonly placedBoxes: PlacedBox[] = Array.from(
    { length: MAX_PLACED_LABELS },
    () => ({ x1: 0, y1: 0, x2: 0, y2: 0 })
  );

  private width = 0;
  private height = 0;
  private pixelRatio = 1;
  private fontSans = "ui-sans-serif, system-ui, sans-serif";
  private namedStars: readonly NamedStarEntry[] = [];
  private constellations: readonly ConstellationCatalogItem[] = [];
  private dsos: readonly DsoCatalogItem[] = [];
  private satellites: readonly SatelliteVisibleEntry[] = [];
  private satellitesEnabled = true;
  private showSubHorizon = false;
  private nightMode = false;
  private selectedPosition: CartesianVec3 | null = null;
  private selectedLabel = "";
  private selectedIsWorldSpace = false;
  private framingConfig: FramingConfig | null = null;
  private selectedConstellationName = "";
  private enabled = true;

  public constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    const rootFont = getComputedStyle(document.documentElement)
      .getPropertyValue("--skyra-font-sans")
      .trim();
    if (rootFont) this.fontSans = rootFont;
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled && this.ctx) {
      this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    }
  }

  public setNamedStars(stars: readonly NamedStarEntry[]): void {
    const deduped = new Map<string, NamedStarEntry>();
    for (const star of [...stars].sort((a, b) => a.magnitude - b.magnitude)) {
      if (!deduped.has(star.name)) {
        deduped.set(star.name, star);
      }
    }
    this.namedStars = [...deduped.values()];
  }

  public setConstellations(items: readonly ConstellationCatalogItem[]): void {
    this.constellations = items;
  }

  public setDsos(items: readonly DsoCatalogItem[]): void {
    this.dsos = items;
  }

  public setSatellites(entries: readonly SatelliteVisibleEntry[], enabled: boolean): void {
    this.satellites = entries;
    this.satellitesEnabled = enabled;
  }

  public setSelectedTarget(
    position: CartesianVec3 | null,
    label: string,
    isWorldSpace = false
  ): void {
    this.selectedPosition = position;
    this.selectedLabel = label;
    this.selectedIsWorldSpace = isWorldSpace;
  }

  public setSelectedConstellation(name: string | null): void {
    this.selectedConstellationName = name ?? "";
  }

  public pickConstellationAtNdc(ndcX: number, ndcY: number): string | null {
    if (!this.enabled || this.width <= 0 || this.height <= 0) return null;
    const px = (ndcX * 0.5 + 0.5) * this.width;
    const py = (-ndcY * 0.5 + 0.5) * this.height;
    for (const box of this.constellationHitBoxes) {
      if (px >= box.x1 && px <= box.x2 && py >= box.y1 && py <= box.y2) {
        return box.name;
      }
    }
    return null;
  }

  public setFramingConfig(config: FramingConfig | null): void {
    this.framingConfig = config;
  }

  public resize(width: number, height: number, pixelRatio: number): void {
    if (width <= 0 || height <= 0) return;
    this.width = width;
    this.height = height;
    this.pixelRatio = pixelRatio;
    this.canvas.width = Math.round(width * pixelRatio);
    this.canvas.height = Math.round(height * pixelRatio);
  }

  public render(
    camera: PerspectiveCamera,
    skyQuat: Quaternion,
    planets: readonly SolarSystemTarget[],
    daylightFade: number,
    bortleFactor: number,
    showConstellations: boolean,
    showGrid: boolean,
    nightMode: boolean,
    showSubHorizon = false,
    comets: readonly CometTarget[] = [],
    meteorShowers: readonly MeteorShowerTarget[] = [],
    simDate = new Date()
  ): void {
    this.nightMode = nightMode;
    this.showSubHorizon = showSubHorizon;
    const ctx = this.ctx;
    if (!ctx || this.width <= 0 || this.height <= 0) return;

    ctx.setTransform(this.pixelRatio, 0, 0, this.pixelRatio, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);
    this.seenNames.clear();
    this.constellationHitBoxes.length = 0;

    let placedCount = this.reserveHudZones();

    if (this.framingConfig?.enabled) {
      this.drawFramingReticle(ctx, camera, this.framingConfig, nightMode);
    }

    if (this.selectedPosition) {
      const reticleCenter = this.drawSelectionReticle(
        ctx,
        camera,
        this.selectedIsWorldSpace ? this.identityQuat : skyQuat,
        this.selectedPosition,
        nightMode
      );
      if (reticleCenter) {
        this.pushBox(
          placedCount,
          reticleCenter.x - RETICLE_PADDING,
          reticleCenter.y - RETICLE_PADDING,
          reticleCenter.x + RETICLE_PADDING,
          reticleCenter.y + RETICLE_PADDING
        );
        placedCount += 1;
      }
    }

    if (!this.enabled) return;

    ctx.font = `500 11px ${this.fontSans}`;
    ctx.textBaseline = "middle";

    if (this.selectedPosition && this.selectedLabel && placedCount < MAX_PLACED_LABELS) {
      const selColor = nightMode ? "#fca5a5" : "#f8fafc";
      const selQuat = this.selectedIsWorldSpace ? this.identityQuat : skyQuat;
      if (
        this.tryDrawLabel(ctx, camera, selQuat, this.selectedPosition, this.selectedLabel, selColor, placedCount)
      ) {
        placedCount += 1;
      }
    }

    for (const planet of planets) {
      if (placedCount >= MAX_PLACED_LABELS) break;
      const color = nightMode ? "#f87171" : planet.colorHex;
      if (
        this.tryDrawLabel(ctx, camera, skyQuat, planet.unitPosition, planet.name, color, placedCount, true)
      ) {
        placedCount += 1;
      }
    }

    if (daylightFade < 0.7) {
      for (const comet of comets) {
        if (placedCount >= MAX_PLACED_LABELS) break;
        if (this.drawCometMarker(ctx, camera, skyQuat, comet, nightMode)) {
          const cometColor = nightMode ? "#fca5a5" : "#67e8f9";
          if (
            this.tryDrawLabel(
              ctx,
              camera,
              skyQuat,
              comet.unitPosition,
              comet.name,
              cometColor,
              placedCount,
              comet.magnitude < 7.5 || comet.name === this.selectedLabel
            )
          ) {
            placedCount += 1;
          }
        }
      }

      for (const shower of meteorShowers) {
        if (placedCount >= MAX_PLACED_LABELS) break;
        const active = isMeteorShowerActive(shower, simDate);
        if (!active && camera.fov > 78 && shower.name !== this.selectedLabel) continue;
        if (this.drawMeteorRadiant(ctx, camera, skyQuat, shower, active, nightMode)) {
          const showerColor = nightMode
            ? "#f87171"
            : active
              ? "#fcd34d"
              : "rgba(251, 191, 36, 0.72)";
          if (
            this.tryDrawLabel(
              ctx,
              camera,
              skyQuat,
              shower.unitPosition,
              `${shower.name} Radiant`,
              showerColor,
              placedCount
            )
          ) {
            placedCount += 1;
          }
        }
      }
    }

    if (this.satellitesEnabled && this.satellites.length > 0) {
      for (const sat of this.satellites) {
        if (placedCount >= MAX_PLACED_LABELS) break;
        const isSelected = sat.name === this.selectedLabel;
        if (sat.category === "starlink" && camera.fov > 28 && !isSelected) continue;
        if (sat.category === "visual" && camera.fov > 62 && !isSelected) continue;
        const color = nightMode
          ? "#f87171"
          : sat.category === "station" || isSelected
            ? "#34d399"
            : "rgba(110, 231, 183, 0.82)";
        if (
          this.tryDrawLabel(
            ctx,
            camera,
            this.identityQuat,
            sat.unitHorizontal,
            sat.name,
            color,
            placedCount
          )
        ) {
          placedCount += 1;
        }
      }
    }

    const starLimitMag =
      2.4 + Math.max(0, 68 - camera.fov) * 0.085 - bortleFactor * 1.4 - daylightFade * 4.8;
    const starColor = nightMode ? "rgba(252, 165, 165, 0.85)" : "rgba(226, 232, 240, 0.82)";

    for (const star of this.namedStars) {
      if (placedCount >= MAX_PLACED_LABELS) break;
      if (star.magnitude > starLimitMag && star.name !== this.selectedLabel) continue;
      if (
        this.tryDrawLabel(
          ctx,
          camera,
          skyQuat,
          star.unitPosition,
          star.name,
          starColor,
          placedCount,
          star.magnitude < 1.35 || star.name === this.selectedLabel
        )
      ) {
        placedCount += 1;
      }
    }

    const dsoLimitMag =
      3.8 + Math.max(0, 68 - camera.fov) * 0.095 - bortleFactor * 1.8 - daylightFade * 6.0;
    const dsoColor = nightMode ? "rgba(248, 113, 113, 0.78)" : "rgba(186, 230, 253, 0.78)";
    for (const dso of this.dsos) {
      if (placedCount >= MAX_PLACED_LABELS) break;
      if (dso.magnitude > dsoLimitMag && dso.name !== this.selectedLabel) continue;
      if (this.tryDrawLabel(ctx, camera, skyQuat, dso.unitPosition, dso.name, dsoColor, placedCount)) {
        placedCount += 1;
      }
    }

    if ((showConstellations || this.selectedConstellationName.length > 0) && daylightFade < 0.75) {
      const baseColor = nightMode ? "rgba(239, 68, 68, 0.52)" : "rgba(125, 211, 252, 0.56)";
      const selColor = nightMode ? "#fecaca" : "#f8fafc";
      for (const c of this.constellations) {
        if (placedCount >= MAX_PLACED_LABELS) break;
        const isSelectedConstellation =
          this.selectedConstellationName.length > 0 &&
          c.name.toLowerCase() === this.selectedConstellationName.toLowerCase();
        if (!showConstellations && !isSelectedConstellation) continue;
        ctx.font = isSelectedConstellation
          ? `600 12px ${this.fontSans}`
          : `500 10px ${this.fontSans}`;
        const label = isSelectedConstellation
          ? c.name.toUpperCase().split("").join(" ")
          : c.name.toUpperCase();
        if (
          this.tryDrawLabel(
            ctx,
            camera,
            skyQuat,
            c.center,
            label,
            isSelectedConstellation ? selColor : baseColor,
            placedCount,
            true
          )
        ) {
          const placed = this.placedBoxes[placedCount];
          if (placed) {
            this.constellationHitBoxes.push({
              name: c.name,
              x1: placed.x1 - 4,
              y1: placed.y1 - 4,
              x2: placed.x2 + 4,
              y2: placed.y2 + 4
            });
          }
          placedCount += 1;
        }
      }
    }

    if (showGrid) {
      this.drawGridDegreeLabels(ctx, camera, nightMode, placedCount);
    }
  }

  private reserveHudZones(): number {
    let count = 0;
    this.pushBox(count++, 0, 0, this.width, 64);
    this.pushBox(count++, 0, Math.max(0, this.height - 76), this.width, this.height);
    if (this.selectedPosition) {
      this.pushBox(count++, 0, Math.max(0, this.height - 420), 408, this.height);
    }
    return count;
  }

  private pushBox(idx: number, x1: number, y1: number, x2: number, y2: number): void {
    const slot = this.placedBoxes[idx];
    if (!slot) return;
    slot.x1 = x1;
    slot.y1 = y1;
    slot.x2 = x2;
    slot.y2 = y2;
  }

  private tryDrawLabel(
    ctx: CanvasRenderingContext2D,
    camera: PerspectiveCamera,
    skyQuat: Quaternion,
    unitEq: CartesianVec3,
    text: string,
    color: string,
    placedCount: number,
    allowDimSubHorizon = false
  ): boolean {
    if (this.seenNames.has(text)) return false;

    this.scratchVec.set(unitEq.x, unitEq.y, unitEq.z).applyQuaternion(skyQuat);
    const isBelowGround = this.scratchVec.y < 0.018;
    if (isBelowGround && !this.showSubHorizon && !allowDimSubHorizon) return false;
    this.scratchVec.multiplyScalar(SKY_RADIUS).project(camera);
    if (this.scratchVec.z > 1) return false;

    const sx = (this.scratchVec.x * 0.5 + 0.5) * this.width;
    const sy = (-this.scratchVec.y * 0.5 + 0.5) * this.height;
    const edgeMargin = 36;

    const isSelected = text === this.selectedLabel;
    const lx = isSelected ? sx + RETICLE_PADDING + 4 : sx + 9;
    const ly = isSelected ? sy : sy - 7;
    const textWidth = ctx.measureText(text).width;
    const x1 = lx - LABEL_PAD_X;
    const y1 = ly - LABEL_PAD_Y;
    const x2 = lx + textWidth + LABEL_PAD_X;
    const y2 = ly + LABEL_PAD_Y;

    if (
      lx - 3 < edgeMargin ||
      lx + textWidth + 3 > this.width - edgeMargin ||
      ly - 8 < 64 ||
      ly + 8 > this.height - 76
    ) {
      return false;
    }

    for (let i = 0; i < placedCount; i += 1) {
      const box = this.placedBoxes[i];
      if (!box) continue;
      if (x1 < box.x2 && x2 > box.x1 && y1 < box.y2 && y2 > box.y1) return false;
    }

    this.seenNames.add(text);
    this.pushBox(placedCount, x1, y1, x2, y2);
    const prevAlpha = ctx.globalAlpha;
    if (isBelowGround && !this.showSubHorizon) {
      ctx.globalAlpha = 0.42;
    }
    ctx.lineJoin = "round";
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = this.nightMode ? "rgba(10, 2, 4, 0.78)" : "rgba(4, 7, 15, 0.78)";
    ctx.strokeText(text, lx, ly);
    ctx.fillStyle = color;
    ctx.fillText(text, lx, ly);
    ctx.globalAlpha = prevAlpha;
    return true;
  }

  private drawGridDegreeLabels(
    ctx: CanvasRenderingContext2D,
    camera: PerspectiveCamera,
    nightMode: boolean,
    placedCount: number
  ): void {
    ctx.font = `500 10px ${this.fontSans}`;
    ctx.textBaseline = "middle";
    ctx.fillStyle = nightMode ? "rgba(239, 68, 68, 0.52)" : "rgba(148, 163, 184, 0.58)";

    for (const az of GRID_CARDINAL_AZS) {
      for (const alt of GRID_ALT_STEPS) {
        const pt = horizontalToUnitCartesian(alt, az);
        this.scratchVec.set(pt.x, pt.y, pt.z).multiplyScalar(SKY_RADIUS).project(camera);
        if (this.scratchVec.z > 1) continue;

        const sx = (this.scratchVec.x * 0.5 + 0.5) * this.width;
        const sy = (-this.scratchVec.y * 0.5 + 0.5) * this.height;
        const lx = sx - 28;
        const ly = sy - 6;
        if (lx < 28 || lx + 24 > this.width - 28 || ly < 72 || ly > this.height - 84) continue;

        let overlaps = false;
        for (let i = 0; i < placedCount; i += 1) {
          const box = this.placedBoxes[i];
          if (!box) continue;
          if (lx - 4 < box.x2 && lx + 28 > box.x1 && ly - 8 < box.y2 && ly + 8 > box.y1) {
            overlaps = true;
            break;
          }
        }
        if (overlaps) continue;

        ctx.fillText(`${String(alt)}°`, lx, ly);
      }
    }
  }

  private drawSelectionReticle(
    ctx: CanvasRenderingContext2D,
    camera: PerspectiveCamera,
    skyQuat: Quaternion,
    unitEq: CartesianVec3,
    nightMode: boolean
  ): { readonly x: number; readonly y: number } | null {
    const worldDir = this.scratchVec.set(unitEq.x, unitEq.y, unitEq.z).applyQuaternion(skyQuat).normalize();
    const camForward = new Vector3();
    camera.getWorldDirection(camForward);
    const cosAng = Math.max(-1, Math.min(1, worldDir.dot(camForward)));
    const angularDeg = Math.round(Math.acos(cosAng) * (180 / Math.PI));

    const viewDir = worldDir.clone().transformDirection(camera.matrixWorldInverse);
    const proj = worldDir.clone().multiplyScalar(SKY_RADIUS).project(camera);
    const sx = (proj.x * 0.5 + 0.5) * this.width;
    const sy = (-proj.y * 0.5 + 0.5) * this.height;
    const behind = viewDir.z >= 0 || proj.z > 1;
    const offscreen =
      behind ||
      !Number.isFinite(sx) ||
      !Number.isFinite(sy) ||
      sx < 24 ||
      sx > this.width - 24 ||
      sy < 70 ||
      sy > this.height - 82;

    if (offscreen) {
      const cx = this.width * 0.5;
      const cy = this.height * 0.5;
      const angle = Math.atan2(-viewDir.y, viewDir.x);
      const dirX = Math.cos(angle);
      const dirY = Math.sin(angle);
      const maxRx = Math.max(40, cx - 58);
      const maxRy = Math.max(40, cy - 94);
      const rayT = Math.min(
        maxRx / Math.max(Math.abs(dirX), 0.001),
        maxRy / Math.max(Math.abs(dirY), 0.001)
      );
      const ax = Math.max(58, Math.min(this.width - 58, cx + dirX * rayT));
      const ay = Math.max(82, Math.min(this.height - 96, cy + dirY * rayT));

      const accent = nightMode ? "#f87171" : "#7dd3fc";
      ctx.save();
      ctx.font = `500 11px ${this.fontSans}`;
      const badgeLabel = `${this.selectedLabel || "Target"} · ${String(angularDeg)}°`;
      const textWidth = ctx.measureText(badgeLabel).width;
      const padX = 10;
      const boxW = textWidth + padX * 2 + 10;
      const boxH = 22;
      const bx = Math.max(24, Math.min(this.width - boxW - 24, ax - boxW * 0.5));
      const by = Math.max(68, Math.min(this.height - 102, ay - boxH * 0.5));

      ctx.fillStyle = nightMode ? "rgba(34, 9, 12, 0.88)" : "rgba(9, 13, 24, 0.84)";
      ctx.strokeStyle = nightMode ? "rgba(248, 113, 113, 0.5)" : "rgba(125, 211, 252, 0.45)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(bx, by, boxW, boxH, 999);
      ctx.fill();
      ctx.stroke();

      ctx.save();
      ctx.translate(bx + 12, by + boxH * 0.5);
      ctx.rotate(angle);
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.moveTo(5, 0);
      ctx.lineTo(-4, -3.5);
      ctx.lineTo(-4, 3.5);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      ctx.fillStyle = nightMode ? "#fecaca" : "#f1f5f9";
      ctx.textBaseline = "middle";
      ctx.fillText(badgeLabel, bx + 21, by + boxH * 0.5 + 0.5);
      ctx.restore();
      return null;
    }

    const arm = 5;
    ctx.strokeStyle = nightMode ? "#f87171" : "rgba(125, 211, 252, 0.92)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(sx - RETICLE_RADIUS, sy - RETICLE_RADIUS + arm);
    ctx.lineTo(sx - RETICLE_RADIUS, sy - RETICLE_RADIUS);
    ctx.lineTo(sx - RETICLE_RADIUS + arm, sy - RETICLE_RADIUS);
    ctx.moveTo(sx + RETICLE_RADIUS - arm, sy - RETICLE_RADIUS);
    ctx.lineTo(sx + RETICLE_RADIUS, sy - RETICLE_RADIUS);
    ctx.lineTo(sx + RETICLE_RADIUS, sy - RETICLE_RADIUS + arm);
    ctx.moveTo(sx + RETICLE_RADIUS, sy + RETICLE_RADIUS - arm);
    ctx.lineTo(sx + RETICLE_RADIUS, sy + RETICLE_RADIUS);
    ctx.lineTo(sx + RETICLE_RADIUS - arm, sy + RETICLE_RADIUS);
    ctx.moveTo(sx - RETICLE_RADIUS + arm, sy + RETICLE_RADIUS);
    ctx.lineTo(sx - RETICLE_RADIUS, sy + RETICLE_RADIUS);
    ctx.lineTo(sx - RETICLE_RADIUS, sy + RETICLE_RADIUS - arm);
    ctx.stroke();
    return { x: sx, y: sy };
  }

  private drawCometMarker(
    ctx: CanvasRenderingContext2D,
    camera: PerspectiveCamera,
    skyQuat: Quaternion,
    comet: CometTarget,
    nightMode: boolean
  ): boolean {
    const headWorld = new Vector3(
      comet.unitPosition.x,
      comet.unitPosition.y,
      comet.unitPosition.z
    ).applyQuaternion(skyQuat);
    if (!this.showSubHorizon && headWorld.y < 0.01) return false;
    const headProj = headWorld.clone().multiplyScalar(SKY_RADIUS).project(camera);
    if (headProj.z > 1) return false;
    const sx = (headProj.x * 0.5 + 0.5) * this.width;
    const sy = (-headProj.y * 0.5 + 0.5) * this.height;
    if (sx < 16 || sx > this.width - 16 || sy < 60 || sy > this.height - 76) return false;

    const tailTipEq = {
      x: comet.unitPosition.x + comet.tailDirectionEq.x * 0.035,
      y: comet.unitPosition.y + comet.tailDirectionEq.y * 0.035,
      z: comet.unitPosition.z + comet.tailDirectionEq.z * 0.035
    };
    const tailProj = new Vector3(tailTipEq.x, tailTipEq.y, tailTipEq.z)
      .applyQuaternion(skyQuat)
      .normalize()
      .multiplyScalar(SKY_RADIUS)
      .project(camera);
    const tx = (tailProj.x * 0.5 + 0.5) * this.width;
    const ty = (-tailProj.y * 0.5 + 0.5) * this.height;
    const dx = tx - sx;
    const dy = ty - sy;
    const len = Math.max(18, Math.min(48, Math.hypot(dx, dy) || 26));
    const ux = Math.hypot(dx, dy) > 0.5 ? dx / Math.hypot(dx, dy) : 0.7;
    const uy = Math.hypot(dx, dy) > 0.5 ? dy / Math.hypot(dx, dy) : -0.7;

    ctx.save();
    const tailGrad = ctx.createLinearGradient(sx, sy, sx + ux * len, sy + uy * len);
    tailGrad.addColorStop(0, nightMode ? "rgba(252, 165, 165, 0.72)" : "rgba(103, 232, 249, 0.76)");
    tailGrad.addColorStop(1, "rgba(103, 232, 249, 0)");
    ctx.strokeStyle = tailGrad;
    ctx.lineWidth = 4;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(sx + ux * len, sy + uy * len);
    ctx.stroke();

    ctx.fillStyle = nightMode ? "#fecaca" : "#cffafe";
    ctx.beginPath();
    ctx.arc(sx, sy, 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return true;
  }

  private drawMeteorRadiant(
    ctx: CanvasRenderingContext2D,
    camera: PerspectiveCamera,
    skyQuat: Quaternion,
    shower: MeteorShowerTarget,
    active: boolean,
    nightMode: boolean
  ): boolean {
    const worldDir = this.scratchVec
      .set(shower.unitPosition.x, shower.unitPosition.y, shower.unitPosition.z)
      .applyQuaternion(skyQuat);
    if (!this.showSubHorizon && worldDir.y < 0.015) return false;
    worldDir.multiplyScalar(SKY_RADIUS).project(camera);
    if (worldDir.z > 1) return false;
    const sx = (worldDir.x * 0.5 + 0.5) * this.width;
    const sy = (-worldDir.y * 0.5 + 0.5) * this.height;
    if (sx < 16 || sx > this.width - 16 || sy < 60 || sy > this.height - 76) return false;

    ctx.save();
    ctx.strokeStyle = nightMode
      ? "rgba(248, 113, 113, 0.75)"
      : active
        ? "rgba(251, 191, 36, 0.85)"
        : "rgba(251, 191, 36, 0.45)";
    ctx.lineWidth = active ? 1.4 : 1.1;
    const innerR = 4;
    const outerR = active ? 12 : 9;
    ctx.beginPath();
    for (let i = 0; i < 8; i += 1) {
      const a = (i / 8) * Math.PI * 2;
      ctx.moveTo(sx + Math.cos(a) * innerR, sy + Math.sin(a) * innerR);
      ctx.lineTo(sx + Math.cos(a) * outerR, sy + Math.sin(a) * outerR);
    }
    ctx.stroke();
    ctx.restore();
    return true;
  }

  private drawFramingReticle(
    ctx: CanvasRenderingContext2D,
    camera: PerspectiveCamera,
    config: FramingConfig,
    nightMode: boolean
  ): void {
    const halfFovTan = Math.tan((camera.fov * Math.PI) / 360);
    if (halfFovTan <= 0) return;

    const cx = this.width * 0.5;
    const cy = this.height * 0.5;

    if (config.mode === "eyepiece") {
      const apertureMm = config.telescopeApertureMm ?? 200;
      const scopeFocalMm = config.telescopeFocalLengthMm ?? 1200;
      const eyepieceMm = config.eyepieceFocalLengthMm ?? 25;
      const afovDeg = config.eyepieceAfovDeg ?? 52;
      const ocular = computeOcularMetrics(apertureMm, scopeFocalMm, eyepieceMm, afovDeg);
      const diamPx =
        (this.height * Math.tan((ocular.trueFovDeg * Math.PI) / 360)) / halfFovTan;
      const radiusPx = Math.max(18, diamPx * 0.5);
      if (radiusPx > Math.max(this.width, this.height) * 1.6) return;

      ctx.save();
      ctx.fillStyle = nightMode ? "rgba(8, 2, 3, 0.76)" : "rgba(4, 7, 15, 0.74)";
      ctx.beginPath();
      ctx.rect(0, 0, this.width, this.height);
      ctx.arc(cx, cy, radiusPx, 0, Math.PI * 2);
      ctx.fill("evenodd");

      ctx.strokeStyle = nightMode ? "rgba(248, 113, 113, 0.85)" : "rgba(56, 189, 248, 0.86)";
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(cx, cy, radiusPx, 0, Math.PI * 2);
      ctx.stroke();

      if (radiusPx > 48) {
        ctx.strokeStyle = nightMode ? "rgba(248, 113, 113, 0.28)" : "rgba(148, 163, 184, 0.34)";
        ctx.lineWidth = 1;
        const tick = Math.min(12, radiusPx * 0.14);
        ctx.beginPath();
        ctx.moveTo(cx - radiusPx, cy);
        ctx.lineTo(cx - radiusPx + tick, cy);
        ctx.moveTo(cx + radiusPx - tick, cy);
        ctx.lineTo(cx + radiusPx, cy);
        ctx.moveTo(cx, cy - radiusPx);
        ctx.lineTo(cx, cy - radiusPx + tick);
        ctx.moveTo(cx, cy + radiusPx - tick);
        ctx.lineTo(cx, cy + radiusPx);
        ctx.stroke();
      }

      ctx.font = `500 10px ${this.fontSans}`;
      ctx.fillStyle = nightMode ? "#fca5a5" : "#bae6fd";
      ctx.textAlign = "center";
      ctx.textBaseline = "bottom";
      ctx.fillText(
        `${ocular.magnification.toFixed(0)}× · ${ocular.trueFovDeg.toFixed(2)}° TFOV · ${ocular.exitPupilMm.toFixed(1)}mm exit`,
        cx,
        Math.max(80, cy - radiusPx - 8)
      );
      ctx.restore();
      return;
    }

    const metrics = computeFramingMetrics(
      config.sensorWidthMm,
      config.sensorHeightMm,
      config.focalLengthMm
    );

    const rectW =
      (this.height * Math.tan((metrics.fovWidthDeg * Math.PI) / 360)) / halfFovTan;
    const rectH =
      (this.height * Math.tan((metrics.fovHeightDeg * Math.PI) / 360)) / halfFovTan;
    if (rectW < 10 || rectH < 10 || rectW > this.width * 2.5) return;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate((config.rotationDeg * Math.PI) / 180);

    const hw = rectW * 0.5;
    const hh = rectH * 0.5;
    ctx.strokeStyle = nightMode ? "rgba(248, 113, 113, 0.85)" : "rgba(56, 189, 248, 0.82)";
    ctx.lineWidth = 1.4;
    ctx.strokeRect(-hw, -hh, rectW, rectH);

    // Subtle rule-of-thirds composition guides when rectangle is large enough to inspect.
    if (rectW > 72 && rectH > 54) {
      ctx.strokeStyle = nightMode ? "rgba(248, 113, 113, 0.22)" : "rgba(56, 189, 248, 0.2)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(-hw + rectW / 3, -hh);
      ctx.lineTo(-hw + rectW / 3, hh);
      ctx.moveTo(-hw + (rectW * 2) / 3, -hh);
      ctx.lineTo(-hw + (rectW * 2) / 3, hh);
      ctx.moveTo(-hw, -hh + rectH / 3);
      ctx.lineTo(hw, -hh + rectH / 3);
      ctx.moveTo(-hw, -hh + (rectH * 2) / 3);
      ctx.lineTo(hw, -hh + (rectH * 2) / 3);
      ctx.stroke();
    }

    ctx.font = `500 10px ${this.fontSans}`;
    ctx.fillStyle = nightMode ? "#fca5a5" : "#bae6fd";
    ctx.textBaseline = "bottom";
    ctx.fillText(
      `${metrics.fovWidthDeg.toFixed(1)}° × ${metrics.fovHeightDeg.toFixed(1)}° · ${String(config.focalLengthMm)} mm`,
      -hw + 4,
      -hh - 5
    );
    ctx.restore();
  }
}
