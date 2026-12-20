import { Quaternion, Vector3, type PerspectiveCamera } from "three";
import {
  CHINESE_MANSIONS,
  CLASSICAL_GREEK_ASTERISMS,
  computeFramingMetrics,
  computeOcularMetrics,
  horizontalToUnitCartesian,
  INDIAN_NAKSHATRAS,
  isMeteorShowerActive,
  LUNAR_FEATURES,
  selenographicToMoonLocal,
  type CartesianVec3,
  type CometTarget,
  type FramingConfig,
  type MeteorShowerTarget,
  type PolarScopeAlignment,
  type SkyCultureMode,
  type SolarSystemTarget,
  type TargetPathPoint
} from "@skyra/astro-core";
import type { ConstellationCatalogItem } from "../core/ConstellationLayer.ts";
import type { DsoCatalogItem } from "../core/DsoLayer.ts";
import type { OrreryLabelItem } from "../core/OrreryLayer.ts";
import type { SatelliteVisibleEntry } from "../workers/satelliteProtocol.ts";

export interface MoonSurfaceProjectionState {
  readonly visible: boolean;
  readonly centerEq: CartesianVec3;
  readonly quaternion: Quaternion;
  readonly radius: number;
}

export interface GalileanMoonLabelEntry {
  readonly name: string;
  readonly unitEq: CartesianVec3;
}

export interface NamedStarEntry {
  readonly id: number;
  readonly name: string;
  readonly magnitude: number;
  readonly unitPosition: CartesianVec3;
}

export interface OffscreenTargetGuide {
  readonly label: string;
  readonly angularDeg: number;
  readonly x: number;
  readonly y: number;
  readonly angleRad: number;
}

interface ConstellationHitBox {
  readonly name: string;
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
}

interface SatelliteHitBox {
  readonly noradId: number;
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

interface PathMarkerItem {
  readonly unitHorizontal: CartesianVec3;
  readonly altDeg: number;
  readonly shortDate: string;
  readonly hoverTitle: string;
  readonly seasonLabel: string | null;
}

const MAX_PLACED_LABELS = 112;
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
  private readonly scratchCamForward = new Vector3();
  private readonly scratchViewDir = new Vector3();
  private readonly scratchProjVec = new Vector3();
  private readonly scratchTailVec = new Vector3();
  private readonly identityQuat = new Quaternion();
  private readonly seenNames = new Set<string>();
  private readonly constellationHitBoxes: ConstellationHitBox[] = [];
  private readonly satelliteHitBoxes: SatelliteHitBox[] = [];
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
  private dimSubHorizon = false;
  private nightMode = false;
  private selectedPosition: CartesianVec3 | null = null;
  private selectedLabel = "";
  private selectedIsWorldSpace = false;
  private framingConfig: FramingConfig | null = null;
  private mountUnitEq: CartesianVec3 | null = null;
  private mountLabel = "MOUNT";
  private polarAlignment: PolarScopeAlignment | null = null;
  private moonProjection: MoonSurfaceProjectionState | null = null;
  private galileanMoons: readonly GalileanMoonLabelEntry[] = [];
  private selectedConstellationName = "";
  private skyCulture: SkyCultureMode = "western";
  private rightInsetPx = 0;
  private bottomLeftReserved = true;
  private enabled = true;
  private onOffscreenGuide: ((guide: OffscreenTargetGuide | null) => void) | undefined;
  private lastGuideKey = "";
  private pathKind: "diurnal" | "analemma" | null = null;
  private pathMarkers: readonly PathMarkerItem[] = [];
  private pointerX: number | null = null;
  private pointerY: number | null = null;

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

  public setRightInsetPx(px: number): void {
    this.rightInsetPx = Math.max(0, px);
  }

  public setBottomLeftCardReserved(reserved: boolean): void {
    this.bottomLeftReserved = reserved;
  }

  public setPointerScreen(x: number | null, y: number | null): void {
    this.pointerX = x;
    this.pointerY = y;
  }

  public setPathMarkers(points: readonly TargetPathPoint[], kind: "diurnal" | "analemma" | null): void {
    this.pathKind = kind;
    if (!kind || points.length === 0) {
      this.pathMarkers = [];
      return;
    }

    const items: PathMarkerItem[] = [];
    if (kind === "analemma") {
      const seasonTargets: ReadonlyArray<{ readonly month: number; readonly day: number; readonly label: string }> = [
        { month: 2, day: 20, label: "20 Mar Eq" },
        { month: 5, day: 21, label: "21 Jun Sol" },
        { month: 8, day: 22, label: "22 Sep Eq" },
        { month: 11, day: 21, label: "21 Dec Sol" }
      ];
      const seasonBestIdx = new Map<number, string>();
      for (const target of seasonTargets) {
        let bestIdx = -1;
        let bestDiffDays = 999;
        for (let i = 0; i < points.length; i += 1) {
          const pt = points[i];
          if (!pt) continue;
          const d = new Date(pt.timeMs);
          const candidate = Date.UTC(d.getUTCFullYear(), target.month, target.day);
          const diffDays = Math.abs(pt.timeMs - candidate) / 86_400_000;
          if (diffDays < bestDiffDays) {
            bestDiffDays = diffDays;
            bestIdx = i;
          }
        }
        if (bestIdx >= 0 && bestDiffDays <= 5.5 && !seasonBestIdx.has(bestIdx)) {
          seasonBestIdx.set(bestIdx, target.label);
        }
      }

      for (let i = 0; i < points.length; i += 1) {
        const pt = points[i];
        if (!pt) continue;
        const seasonLabel = seasonBestIdx.get(i) ?? null;
        const isDot = i === 0 || (Math.abs(pt.offsetHours) > 0.01 && Math.abs(pt.offsetHours % 2) < 0.01);
        if (!isDot && !seasonLabel) continue;
        const d = new Date(pt.timeMs);
        const altDeg = (Math.asin(Math.max(-1, Math.min(1, pt.unitHorizontal.y))) * 180) / Math.PI;
        const shortDate = d.toLocaleDateString(undefined, { day: "2-digit", month: "short" });
        const fullDate = d.toLocaleDateString(undefined, { day: "2-digit", month: "short", year: "numeric" });
        items.push({
          unitHorizontal: pt.unitHorizontal,
          altDeg,
          shortDate,
          hoverTitle: seasonLabel ? `${seasonLabel} · Alt ${altDeg.toFixed(1)}°` : `${fullDate} · Alt ${altDeg.toFixed(1)}°`,
          seasonLabel
        });
      }
    } else {
      for (const pt of points) {
        if (Math.abs(pt.offsetHours) <= 0.01 || Math.abs(pt.offsetHours % 2) >= 0.01) continue;
        const d = new Date(pt.timeMs);
        const altDeg = (Math.asin(Math.max(-1, Math.min(1, pt.unitHorizontal.y))) * 180) / Math.PI;
        const hm = d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", hour12: false });
        items.push({
          unitHorizontal: pt.unitHorizontal,
          altDeg,
          shortDate: hm,
          hoverTitle: `${hm} · Alt ${altDeg.toFixed(1)}°`,
          seasonLabel: null
        });
      }
    }

    this.pathMarkers = items;
  }

  public setOffscreenGuideListener(
    listener: ((guide: OffscreenTargetGuide | null) => void) | undefined
  ): void {
    this.onOffscreenGuide = listener;
  }

  private emitOffscreenGuide(guide: OffscreenTargetGuide | null): void {
    if (!this.onOffscreenGuide) return;
    const key = guide
      ? `${guide.label}:${String(guide.angularDeg)}:${String(Math.round(guide.x / 2))}:${String(Math.round(guide.y / 2))}:${String(Math.round(guide.angleRad * 25))}`
      : "";
    if (key === this.lastGuideKey) return;
    this.lastGuideKey = key;
    this.onOffscreenGuide(guide);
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

  public setSkyCulture(culture: SkyCultureMode): void {
    this.skyCulture = culture;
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

  public pickSatelliteAtNdc(ndcX: number, ndcY: number): number | null {
    if (!this.satellitesEnabled || this.width <= 0 || this.height <= 0) return null;
    const px = (ndcX * 0.5 + 0.5) * this.width;
    const py = (-ndcY * 0.5 + 0.5) * this.height;
    for (const box of this.satelliteHitBoxes) {
      if (px >= box.x1 && px <= box.x2 && py >= box.y1 && py <= box.y2) {
        return box.noradId;
      }
    }
    return null;
  }

  public setFramingConfig(config: FramingConfig | null): void {
    this.framingConfig = config;
  }

  public setMountPointer(unitEq: CartesianVec3 | null, label = "MOUNT"): void {
    this.mountUnitEq = unitEq;
    this.mountLabel = label;
  }

  public setPolarAlignment(alignment: PolarScopeAlignment | null): void {
    this.polarAlignment = alignment;
  }

  public setMoonProjectionState(state: MoonSurfaceProjectionState | null): void {
    this.moonProjection = state;
  }

  public setGalileanMoons(entries: readonly GalileanMoonLabelEntry[]): void {
    this.galileanMoons = entries;
  }

  public renderOrreryLabels(
    camera: PerspectiveCamera,
    items: readonly OrreryLabelItem[],
    nightMode: boolean
  ): void {
    const ctx = this.ctx;
    if (!ctx || this.width <= 0 || this.height <= 0) return;
    ctx.setTransform(this.pixelRatio, 0, 0, this.pixelRatio, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);
    if (!this.enabled) return;

    ctx.font = `500 11px ${this.fontSans}`;
    ctx.textBaseline = "middle";
    const occupied: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
    for (const item of items) {
      this.scratchVec.copy(item.worldPos).project(camera);
      if (this.scratchVec.z > 1) continue;
      const sx = (this.scratchVec.x * 0.5 + 0.5) * this.width;
      let sy = (-this.scratchVec.y * 0.5 + 0.5) * this.height;
      const w = ctx.measureText(item.name).width;
      for (const box of occupied) {
        if (sx + 9 < box.x2 && sx + 14 + w > box.x1 && sy - 14 < box.y2 && sy + 2 > box.y1) {
          sy = box.y2 + 12;
        }
      }
      if (sx < 24 || sx + w > this.width - 24 || sy < 68 || sy > this.height - 80) continue;
      occupied.push({ x1: sx + 7, y1: sy - 14, x2: sx + 14 + w, y2: sy + 2 });
      ctx.lineJoin = "round";
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = nightMode ? "rgba(10, 2, 4, 0.85)" : "rgba(4, 7, 15, 0.85)";
      ctx.strokeText(item.name, sx + 9, sy - 6);
      ctx.fillStyle = item.colorHex;
      ctx.fillText(item.name, sx + 9, sy - 6);
    }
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
    simDate = new Date(),
    starMagOffset = 0,
    dimSubHorizon = false
  ): void {
    this.nightMode = nightMode;
    this.showSubHorizon = showSubHorizon;
    this.dimSubHorizon = dimSubHorizon;
    const ctx = this.ctx;
    if (!ctx || this.width <= 0 || this.height <= 0) return;

    ctx.setTransform(this.pixelRatio, 0, 0, this.pixelRatio, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);
    this.seenNames.clear();
    this.constellationHitBoxes.length = 0;
    this.satelliteHitBoxes.length = 0;

    let placedCount = this.reserveHudZones();

    if (this.framingConfig?.enabled) {
      this.drawFramingReticle(ctx, camera, this.framingConfig, nightMode);
    }

    if (this.mountUnitEq) {
      this.drawMountCrosshair(ctx, camera, skyQuat, this.mountUnitEq, nightMode);
    }

    if (this.pathMarkers.length > 0) {
      this.drawPathMarkersAndTooltip(ctx, camera, nightMode);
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
    } else {
      this.emitOffscreenGuide(null);
    }

    if (!this.enabled) return;

    ctx.font = `500 11px ${this.fontSans}`;
    ctx.textBaseline = "middle";

    if (this.selectedPosition && this.selectedLabel && placedCount < MAX_PLACED_LABELS) {
      const selColor = nightMode ? "#fca5a5" : "#f8fafc";
      const selQuat = this.selectedIsWorldSpace ? this.identityQuat : skyQuat;
      if (
        this.tryDrawLabel(
          ctx,
          camera,
          selQuat,
          this.selectedPosition,
          this.selectedLabel,
          selColor,
          placedCount,
          true
        )
      ) {
        placedCount += 1;
      }
    }

    const planetLimitMag =
      6.2 - Math.pow(bortleFactor, 1.15) * 3.8 + Math.max(0, 68 - camera.fov) * 0.09 - daylightFade * 5.0;
    for (const planet of planets) {
      if (placedCount >= MAX_PLACED_LABELS) break;
      const isSelected = planet.name === this.selectedLabel;
      const alwaysShowBody = planet.id === "sun" || planet.id === "moon";
      if (!alwaysShowBody && !isSelected && planet.magnitude > planetLimitMag) continue;
      const color = nightMode ? "#f87171" : planet.colorHex;
      if (
        this.tryDrawLabel(
          ctx,
          camera,
          skyQuat,
          planet.unitPosition,
          planet.name,
          color,
          placedCount,
          isSelected
        )
      ) {
        placedCount += 1;
      }
    }

    if (camera.fov < 10.5 && this.galileanMoons.length > 0) {
      ctx.font = `500 10px ${this.fontSans}`;
      const moonColor = nightMode ? "#fca5a5" : "#fef3c7";
      for (const gm of this.galileanMoons) {
        if (placedCount >= MAX_PLACED_LABELS) break;
        if (this.tryDrawLabel(ctx, camera, skyQuat, gm.unitEq, gm.name, moonColor, placedCount, false)) {
          placedCount += 1;
        }
      }
      ctx.font = `500 11px ${this.fontSans}`;
    }

    if (camera.fov < 2.6 && this.moonProjection?.visible) {
      const mProj = this.moonProjection;
      const mLen = Math.hypot(mProj.centerEq.x, mProj.centerEq.y, mProj.centerEq.z) || 1;
      const toEarthX = -mProj.centerEq.x / mLen;
      const toEarthY = -mProj.centerEq.y / mLen;
      const toEarthZ = -mProj.centerEq.z / mLen;
      ctx.font = `500 9.5px ${this.fontSans}`;
      for (const feat of LUNAR_FEATURES) {
        if (placedCount >= MAX_PLACED_LABELS) break;
        const local = selenographicToMoonLocal(feat.latDeg, feat.lonDeg);
        this.scratchVec.set(local.x, local.y, local.z).applyQuaternion(mProj.quaternion);
        const dotEarth =
          this.scratchVec.x * toEarthX + this.scratchVec.y * toEarthY + this.scratchVec.z * toEarthZ;
        if (dotEarth < 0.24) continue;

        const wx = mProj.centerEq.x + this.scratchVec.x * mProj.radius;
        const wy = mProj.centerEq.y + this.scratchVec.y * mProj.radius;
        const wz = mProj.centerEq.z + this.scratchVec.z * mProj.radius;
        const wLen = Math.hypot(wx, wy, wz) || 1;
        const featColor = nightMode
          ? "#fca5a5"
          : feat.kind === "landing"
            ? "#fcd34d"
            : feat.kind === "crater"
              ? "#e0f2fe"
              : "#93c5fd";
        if (
          this.tryDrawLabel(
            ctx,
            camera,
            skyQuat,
            { x: wx / wLen, y: wy / wLen, z: wz / wLen },
            feat.name,
            featColor,
            placedCount,
            false
          )
        ) {
          placedCount += 1;
        }
      }
      ctx.font = `500 11px ${this.fontSans}`;
    }

    if (daylightFade < 0.7) {
      const cometLimitMag =
        13.5 - Math.pow(bortleFactor, 1.1) * 11.0 + Math.max(0, 68 - camera.fov) * 0.1 - daylightFade * 6.5;
      for (const comet of comets) {
        if (placedCount >= MAX_PLACED_LABELS) break;
        const isSelected = comet.name === this.selectedLabel;
        if (!isSelected && comet.magnitude > cometLimitMag) continue;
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
              isSelected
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
              placedCount,
              false,
              active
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
        if (this.showSubHorizon || sat.unitHorizontal.y >= 0) {
          this.scratchVec.set(sat.unitHorizontal.x, sat.unitHorizontal.y, sat.unitHorizontal.z);
          this.scratchVec.multiplyScalar(SKY_RADIUS).project(camera);
          if (this.scratchVec.z <= 1) {
            const sx = (this.scratchVec.x * 0.5 + 0.5) * this.width;
            const sy = (-this.scratchVec.y * 0.5 + 0.5) * this.height;
            if (sx >= 16 && sx <= this.width - 16 && sy >= 56 && sy <= this.height - 64) {
              this.satelliteHitBoxes.push({
                noradId: sat.noradId,
                x1: sx - 12,
                y1: sy - 12,
                x2: sx + 12,
                y2: sy + 12
              });
            }
          }
        }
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
          const placed = this.placedBoxes[placedCount];
          if (placed) {
            this.satelliteHitBoxes.push({
              noradId: sat.noradId,
              x1: placed.x1,
              y1: placed.y1 - 4,
              x2: placed.x2,
              y2: placed.y2 + 4
            });
          }
          placedCount += 1;
        }
      }
    }

    const starLimitMag =
      2.4 +
      starMagOffset * 0.65 +
      Math.max(0, 68 - camera.fov) * 0.085 -
      Math.pow(bortleFactor, 1.15) * 1.4 -
      daylightFade * 4.8;
    const starColor = nightMode ? "rgba(252, 165, 165, 0.85)" : "rgba(226, 232, 240, 0.82)";

    for (const star of this.namedStars) {
      if (placedCount >= MAX_PLACED_LABELS) break;
      const isSelected = star.name === this.selectedLabel;
      if (star.magnitude > starLimitMag && !isSelected) continue;
      if (bortleFactor >= 0.82 && !isSelected && camera.fov > 20 && star.magnitude >= 0) {
        const starAlt =
          skyQuat.w === 0 && skyQuat.x === 0 && skyQuat.y === 0 && skyQuat.z === 0
            ? star.unitPosition.y
            : this.scratchVec
                .set(star.unitPosition.x, star.unitPosition.y, star.unitPosition.z)
                .applyQuaternion(skyQuat).y;
        if (starAlt < 0.21) continue;
      }
      if (
        this.tryDrawLabel(
          ctx,
          camera,
          skyQuat,
          star.unitPosition,
          star.name,
          starColor,
          placedCount,
          isSelected
        )
      ) {
        placedCount += 1;
      }
    }

    const dsoLimitMag =
      3.8 + Math.max(0, 68 - camera.fov) * 0.095 - bortleFactor * 2.8 - daylightFade * 6.0;
    const dsoColor = nightMode ? "rgba(248, 113, 113, 0.78)" : "rgba(186, 230, 253, 0.78)";
    for (const dso of this.dsos) {
      if (placedCount >= MAX_PLACED_LABELS) break;
      const isSelected = dso.name === this.selectedLabel;
      if (bortleFactor >= 0.82 && camera.fov > 18 && !isSelected) continue;
      if (dso.magnitude > dsoLimitMag && !isSelected) continue;
      if (this.tryDrawLabel(ctx, camera, skyQuat, dso.unitPosition, dso.name, dsoColor, placedCount)) {
        placedCount += 1;
      }
    }

    if ((showConstellations || this.selectedConstellationName.length > 0) && daylightFade < 0.75) {
      const showWestern = this.skyCulture === "western" || this.skyCulture === "both";
      if (showWestern) {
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
              isSelectedConstellation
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

      if (showConstellations && (this.skyCulture === "nakshatras" || this.skyCulture === "both")) {
        const nakColor = nightMode ? "rgba(248, 113, 113, 0.74)" : "rgba(252, 211, 77, 0.80)";
        ctx.font = `500 10px ${this.fontSans}`;
        for (const nak of INDIAN_NAKSHATRAS) {
          if (placedCount >= MAX_PLACED_LABELS) break;
          if (this.tryDrawLabel(ctx, camera, skyQuat, nak.center, nak.name, nakColor, placedCount)) {
            placedCount += 1;
          }
        }
      }

      if (showConstellations && this.skyCulture === "chinese") {
        const xiuColor = nightMode ? "rgba(248, 113, 113, 0.76)" : "rgba(45, 212, 191, 0.84)";
        ctx.font = `500 10px ${this.fontSans}`;
        for (const xiu of CHINESE_MANSIONS) {
          if (placedCount >= MAX_PLACED_LABELS) break;
          if (this.tryDrawLabel(ctx, camera, skyQuat, xiu.center, xiu.name, xiuColor, placedCount)) {
            placedCount += 1;
          }
        }
      }

      if (showConstellations && this.skyCulture === "classical") {
        const greekColor = nightMode ? "rgba(248, 113, 113, 0.76)" : "rgba(196, 181, 253, 0.84)";
        ctx.font = `500 10px ${this.fontSans}`;
        for (const grk of CLASSICAL_GREEK_ASTERISMS) {
          if (placedCount >= MAX_PLACED_LABELS) break;
          if (this.tryDrawLabel(ctx, camera, skyQuat, grk.center, grk.name, greekColor, placedCount)) {
            placedCount += 1;
          }
        }
      }
    }

    if (showGrid) {
      this.drawGridDegreeLabels(ctx, camera, nightMode, placedCount);
    }
  }

  private reserveHudZones(): number {
    let count = 0;
    this.pushBox(count++, 0, 0, this.width, 72);
    const bottomReserve = this.width < 640 ? 124 : 84;
    this.pushBox(count++, 0, Math.max(0, this.height - bottomReserve), this.width, this.height);
    if (this.selectedPosition) {
      this.pushBox(count++, 0, Math.max(0, this.height - 460), 408, this.height);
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
    allowDimSubHorizon = false,
    allowFlipLeft = false
  ): boolean {
    if (this.seenNames.has(text)) return false;

    this.scratchVec.set(unitEq.x, unitEq.y, unitEq.z).applyQuaternion(skyQuat);
    const isBelowGround = this.scratchVec.y < 0.0;
    if (isBelowGround && !this.showSubHorizon && !allowDimSubHorizon) return false;
    this.scratchVec.multiplyScalar(SKY_RADIUS).project(camera);
    if (this.scratchVec.z > 1) return false;

    const sx = (this.scratchVec.x * 0.5 + 0.5) * this.width;
    const sy = (-this.scratchVec.y * 0.5 + 0.5) * this.height;
    const edgeMargin = 36;

    const isSelected = text === this.selectedLabel;
    const ly = isSelected ? sy : sy - 7;
    if (ly - 8 < 64 || ly + 8 > this.height - 76) return false;
    const textWidth = ctx.measureText(text).width;

    const candidatesX = isSelected
      ? [sx + RETICLE_PADDING + 4]
      : allowFlipLeft
        ? [sx + 9, sx - textWidth - 10]
        : [sx + 9];

    let chosenX: number | null = null;
    for (const candidateLx of candidatesX) {
      if (candidateLx - 3 < edgeMargin || candidateLx + textWidth + 3 > this.width - edgeMargin) {
        continue;
      }
      const x1 = candidateLx - LABEL_PAD_X;
      const y1 = ly - LABEL_PAD_Y;
      const x2 = candidateLx + textWidth + LABEL_PAD_X;
      const y2 = ly + LABEL_PAD_Y;
      let overlaps = false;
      for (let i = 0; i < placedCount; i += 1) {
        const box = this.placedBoxes[i];
        if (!box) continue;
        if (x1 < box.x2 && x2 > box.x1 && y1 < box.y2 && y2 > box.y1) {
          overlaps = true;
          break;
        }
      }
      if (!overlaps) {
        chosenX = candidateLx;
        break;
      }
    }
    if (chosenX === null) return false;

    const lx = chosenX;
    const x1 = lx - LABEL_PAD_X;
    const y1 = ly - LABEL_PAD_Y;
    const x2 = lx + textWidth + LABEL_PAD_X;
    const y2 = ly + LABEL_PAD_Y;

    this.seenNames.add(text);
    this.pushBox(placedCount, x1, y1, x2, y2);
    const prevAlpha = ctx.globalAlpha;
    if (isBelowGround && (!this.showSubHorizon || this.dimSubHorizon)) {
      ctx.globalAlpha = 0.44;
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

    const altSteps = this.showSubHorizon
      ? [...GRID_ALT_STEPS, -15, -30, -45, -60, -75]
      : [...GRID_ALT_STEPS];

    for (const az of GRID_CARDINAL_AZS) {
      for (const alt of altSteps) {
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

        ctx.fillStyle = nightMode
          ? alt < 0 && this.dimSubHorizon
            ? "rgba(239, 68, 68, 0.36)"
            : "rgba(239, 68, 68, 0.52)"
          : alt < 0 && this.dimSubHorizon
            ? "rgba(148, 163, 184, 0.38)"
            : "rgba(148, 163, 184, 0.58)";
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
    const camForward = this.scratchCamForward;
    camera.getWorldDirection(camForward);
    const cosAng = Math.max(-1, Math.min(1, worldDir.dot(camForward)));
    const angularDeg = Math.round(Math.acos(cosAng) * (180 / Math.PI));

    const viewDir = this.scratchViewDir.copy(worldDir).transformDirection(camera.matrixWorldInverse);
    const proj = this.scratchProjVec.copy(worldDir).multiplyScalar(SKY_RADIUS).project(camera);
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
      const topSafe = 82;
      const bottomSafe = this.width < 640 ? Math.max(topSafe + 80, this.height - 320) : Math.max(topSafe + 80, this.height - 118);
      const sidePad = Math.min(88, this.width * 0.22);
      const minX = sidePad;
      const maxX = Math.max(minX + 40, this.width - Math.max(sidePad, this.rightInsetPx));
      const tPosX = dirX > 0.001 ? (maxX - cx) / dirX : dirX < -0.001 ? (minX - cx) / dirX : 1e6;
      const tPosY = dirY > 0.001 ? (bottomSafe - cy) / dirY : dirY < -0.001 ? (topSafe - cy) / dirY : 1e6;
      const rayT = Math.max(24, Math.min(tPosX, tPosY));
      const x = Math.max(minX, Math.min(maxX, cx + dirX * rayT));
      let y = Math.max(topSafe, Math.min(bottomSafe, cy + dirY * rayT));
      // Keep the offscreen indicator clear of floating bottom-left ObjectInfoCard when active.
      if (this.bottomLeftReserved && this.width >= 640 && x < 424 && y > this.height - 560) {
        y = Math.max(topSafe, this.height - 560);
      }
      this.emitOffscreenGuide({
        label: this.selectedLabel || "Target",
        angularDeg,
        x,
        y,
        angleRad: angle
      });
      return null;
    }

    this.emitOffscreenGuide(null);

    const isBelowGround = worldDir.y < 0;
    ctx.save();
    if (isBelowGround) {
      ctx.setLineDash([4, 3]);
    }
    const arm = 5;
    ctx.strokeStyle = nightMode
      ? isBelowGround
        ? "rgba(248, 113, 113, 0.72)"
        : "#f87171"
      : isBelowGround
        ? "rgba(125, 211, 252, 0.68)"
        : "rgba(125, 211, 252, 0.92)";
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
    if (isBelowGround) {
      ctx.setLineDash([]);
      ctx.fillStyle = nightMode ? "rgba(248, 113, 113, 0.72)" : "rgba(125, 211, 252, 0.68)";
      ctx.beginPath();
      ctx.arc(sx, sy, 2.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = `500 9px ${this.fontSans}`;
      ctx.textBaseline = "top";
      ctx.fillText("Below horizon", sx - 28, sy + RETICLE_RADIUS + 4);
    }
    ctx.restore();
    return { x: sx, y: sy };
  }

  private drawPathMarkersAndTooltip(
    ctx: CanvasRenderingContext2D,
    camera: PerspectiveCamera,
    nightMode: boolean
  ): void {
    let hovered: { readonly x: number; readonly y: number; readonly marker: PathMarkerItem } | null = null;
    let bestDist = 18;

    ctx.save();
    ctx.font = `500 9.5px ${this.fontSans}`;
    ctx.textBaseline = "middle";

    for (const marker of this.pathMarkers) {
      const vec = this.scratchVec.set(
        marker.unitHorizontal.x,
        marker.unitHorizontal.y,
        marker.unitHorizontal.z
      );
      const viewDir = this.scratchViewDir.copy(vec).transformDirection(camera.matrixWorldInverse);
      const proj = this.scratchProjVec.copy(vec).multiplyScalar(SKY_RADIUS).project(camera);
      if (viewDir.z >= 0 || proj.z > 1) continue;

      const sx = (proj.x * 0.5 + 0.5) * this.width;
      const sy = (-proj.y * 0.5 + 0.5) * this.height;
      if (!Number.isFinite(sx) || !Number.isFinite(sy) || sx < 12 || sx > this.width - 12 || sy < 52 || sy > this.height - 64) {
        continue;
      }

      if (this.pointerX !== null && this.pointerY !== null) {
        const dist = Math.hypot(sx - this.pointerX, sy - this.pointerY);
        if (dist < bestDist) {
          bestDist = dist;
          hovered = { x: sx, y: sy, marker };
        }
      }

      if (marker.seasonLabel) {
        const above = marker.unitHorizontal.y >= 0;
        ctx.fillStyle = nightMode
          ? "rgba(252, 165, 165, 0.85)"
          : above
            ? "rgba(253, 224, 71, 0.82)"
            : "rgba(148, 163, 184, 0.62)";
        ctx.beginPath();
        ctx.arc(sx, sy, 2.4, 0, Math.PI * 2);
        ctx.fill();

        const lblX = sx + 6;
        const lblY = sy - 4;
        ctx.lineJoin = "round";
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = nightMode ? "rgba(10, 2, 4, 0.78)" : "rgba(4, 7, 15, 0.78)";
        ctx.strokeText(marker.seasonLabel, lblX, lblY);
        ctx.fillText(marker.seasonLabel, lblX, lblY);
      }
    }

    if (hovered) {
      const { x, y, marker } = hovered;
      ctx.strokeStyle = nightMode
        ? "#f87171"
        : this.pathKind === "analemma"
          ? "#fbbf24"
          : "#38bdf8";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(x, y, 4.5, 0, Math.PI * 2);
      ctx.stroke();

      ctx.font = `600 10.5px ${this.fontSans}`;
      const textW = ctx.measureText(marker.hoverTitle).width;
      const boxW = textW + 14;
      const boxH = 22;
      const boxX = Math.max(12, Math.min(this.width - boxW - 12, x + 10));
      const boxY = Math.max(60, Math.min(this.height - boxH - 64, y - 28));

      ctx.fillStyle = "rgba(8, 13, 25, 0.92)";
      ctx.strokeStyle = nightMode ? "rgba(248, 113, 113, 0.45)" : "rgba(148, 163, 184, 0.35)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(boxX, boxY, boxW, boxH, 6);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "#f8fafc";
      ctx.textBaseline = "middle";
      ctx.fillText(marker.hoverTitle, boxX + 7, boxY + boxH * 0.5 + 0.5);
    }

    ctx.restore();
  }

  private drawCometMarker(
    ctx: CanvasRenderingContext2D,
    camera: PerspectiveCamera,
    skyQuat: Quaternion,
    comet: CometTarget,
    nightMode: boolean
  ): boolean {
    const headWorld = this.scratchVec
      .set(comet.unitPosition.x, comet.unitPosition.y, comet.unitPosition.z)
      .applyQuaternion(skyQuat);
    if (!this.showSubHorizon && headWorld.y < 0.01) return false;
    const headProj = this.scratchProjVec.copy(headWorld).multiplyScalar(SKY_RADIUS).project(camera);
    if (headProj.z > 1) return false;
    const sx = (headProj.x * 0.5 + 0.5) * this.width;
    const sy = (-headProj.y * 0.5 + 0.5) * this.height;
    if (sx < 16 || sx > this.width - 16 || sy < 60 || sy > this.height - 76) return false;

    const tailProj = this.scratchTailVec
      .set(
        comet.unitPosition.x + comet.tailDirectionEq.x * 0.035,
        comet.unitPosition.y + comet.tailDirectionEq.y * 0.035,
        comet.unitPosition.z + comet.tailDirectionEq.z * 0.035
      )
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

    if (config.mode === "polar") {
      this.drawPolarScopeReticle(ctx, cx, cy, halfFovTan, nightMode);
      return;
    }

    if (config.mode === "telrad" || config.telradEnabled) {
      this.drawTelradRings(ctx, cx, cy, halfFovTan);
      if (config.mode === "telrad") return;
    }

    if (config.mode === "eyepiece") {
      const apertureMm = config.telescopeApertureMm ?? 200;
      const scopeFocalMm = config.telescopeFocalLengthMm ?? 1200;
      const eyepieceMm = config.eyepieceFocalLengthMm ?? 25;
      const afovDeg = config.eyepieceAfovDeg ?? 52;
      const barlow = config.barlowFactor ?? 1;
      const ocular = computeOcularMetrics(apertureMm, scopeFocalMm, eyepieceMm, afovDeg, barlow);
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
    const cols = Math.max(1, Math.min(4, config.mosaicCols ?? 1));
    const rows = Math.max(1, Math.min(4, config.mosaicRows ?? 1));
    const overlapFrac = Math.max(0, Math.min(0.45, (config.mosaicOverlapPct ?? 15) / 100));
    if (rectW < 8 || rectH < 8 || rectW * cols > this.width * 2.5) return;

    const stepW = rectW * (1 - overlapFrac);
    const stepH = rectH * (1 - overlapFrac);
    const totalW = rectW + (cols - 1) * stepW;
    const totalH = rectH + (rows - 1) * stepH;
    const totalFovW = metrics.fovWidthDeg * (1 + (cols - 1) * (1 - overlapFrac));
    const totalFovH = metrics.fovHeightDeg * (1 + (rows - 1) * (1 - overlapFrac));

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate((config.rotationDeg * Math.PI) / 180);

    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        const px = (c - (cols - 1) * 0.5) * stepW;
        const py = (r - (rows - 1) * 0.5) * stepH;
        const hw = rectW * 0.5;
        const hh = rectH * 0.5;

        ctx.strokeStyle = nightMode ? "rgba(248, 113, 113, 0.82)" : "rgba(56, 189, 248, 0.82)";
        ctx.lineWidth = cols > 1 || rows > 1 ? 1.2 : 1.4;
        ctx.strokeRect(px - hw, py - hh, rectW, rectH);

        if ((cols > 1 || rows > 1) && rectW > 34 && rectH > 24) {
          ctx.font = `500 9.5px ${this.fontSans}`;
          ctx.fillStyle = nightMode ? "rgba(252, 165, 165, 0.8)" : "rgba(186, 230, 253, 0.8)";
          ctx.textBaseline = "top";
          ctx.textAlign = "left";
          ctx.fillText(`R${String(r + 1)}C${String(c + 1)}`, px - hw + 4, py - hh + 4);
        }

        if (cols === 1 && rows === 1 && rectW > 72 && rectH > 54) {
          ctx.strokeStyle = nightMode ? "rgba(248, 113, 113, 0.22)" : "rgba(56, 189, 248, 0.2)";
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(px - hw + rectW / 3, py - hh);
          ctx.lineTo(px - hw + rectW / 3, py + hh);
          ctx.moveTo(px - hw + (rectW * 2) / 3, py - hh);
          ctx.lineTo(px - hw + (rectW * 2) / 3, py + hh);
          ctx.moveTo(px - hw, py - hh + rectH / 3);
          ctx.lineTo(px + hw, py - hh + rectH / 3);
          ctx.moveTo(px - hw, py - hh + (rectH * 2) / 3);
          ctx.lineTo(px + hw, py - hh + (rectH * 2) / 3);
          ctx.stroke();
        }
      }
    }

    ctx.font = `500 10px ${this.fontSans}`;
    ctx.fillStyle = nightMode ? "#fca5a5" : "#bae6fd";
    const topClipped = cy - totalH * 0.5 < 82;
    ctx.textBaseline = topClipped ? "top" : "bottom";
    ctx.textAlign = "left";
    const header =
      cols > 1 || rows > 1
        ? `${String(cols)}×${String(rows)} Mosaic (${String(Math.round(overlapFrac * 100))}% ovl) · ${totalFovW.toFixed(1)}° × ${totalFovH.toFixed(1)}°`
        : `${metrics.fovWidthDeg.toFixed(1)}° × ${metrics.fovHeightDeg.toFixed(1)}° · ${String(config.focalLengthMm)} mm`;
    ctx.fillText(header, -totalW * 0.5 + 4, topClipped ? -totalH * 0.5 + 16 : -totalH * 0.5 - 5);
    ctx.restore();
  }

  private drawMountCrosshair(
    ctx: CanvasRenderingContext2D,
    camera: PerspectiveCamera,
    skyQuat: Quaternion,
    unitEq: CartesianVec3,
    nightMode: boolean
  ): void {
    const worldDir = this.scratchVec.set(unitEq.x, unitEq.y, unitEq.z).applyQuaternion(skyQuat).normalize();
    const viewDir = this.scratchViewDir.copy(worldDir).transformDirection(camera.matrixWorldInverse);
    if (viewDir.z >= 0) return;
    const proj = this.scratchProjVec.copy(worldDir).multiplyScalar(SKY_RADIUS).project(camera);
    if (proj.z > 1) return;
    const sx = (proj.x * 0.5 + 0.5) * this.width;
    const sy = (-proj.y * 0.5 + 0.5) * this.height;
    if (sx < 16 || sx > this.width - 16 || sy < 60 || sy > this.height - 76) return;

    ctx.save();
    ctx.strokeStyle = nightMode ? "#f87171" : "#fbbf24";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(sx, sy, 12, 0, Math.PI * 2);
    ctx.moveTo(sx - 18, sy);
    ctx.lineTo(sx - 6, sy);
    ctx.moveTo(sx + 6, sy);
    ctx.lineTo(sx + 18, sy);
    ctx.moveTo(sx, sy - 18);
    ctx.lineTo(sx, sy - 6);
    ctx.moveTo(sx, sy + 6);
    ctx.lineTo(sx, sy + 18);
    ctx.stroke();

    ctx.font = `600 9.5px ${this.fontSans}`;
    ctx.fillStyle = nightMode ? "#fecaca" : "#fef08a";
    ctx.textBaseline = "bottom";
    ctx.textAlign = "center";
    ctx.fillText(this.mountLabel, sx, sy - 15);
    ctx.restore();
  }

  private drawTelradRings(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    halfFovTan: number
  ): void {
    const ringsDeg = [0.5, 2.0, 4.0] as const;
    ctx.save();
    ctx.strokeStyle = "rgba(239, 68, 68, 0.82)";
    ctx.lineWidth = 1.25;
    let outerRadius = 0;

    for (const diamDeg of ringsDeg) {
      const radiusPx = ((this.height * Math.tan((diamDeg * Math.PI) / 360)) / halfFovTan) * 0.5;
      if (radiusPx < 4 || radiusPx > Math.max(this.width, this.height) * 1.4) continue;
      outerRadius = Math.max(outerRadius, radiusPx);
      ctx.beginPath();
      ctx.arc(cx, cy, radiusPx, 0, Math.PI * 2);
      ctx.stroke();
    }

    if (outerRadius > 20) {
      const innerGap = Math.max(6, outerRadius * 0.14);
      ctx.beginPath();
      ctx.moveTo(cx - outerRadius * 1.15, cy);
      ctx.lineTo(cx - innerGap, cy);
      ctx.moveTo(cx + innerGap, cy);
      ctx.lineTo(cx + outerRadius * 1.15, cy);
      ctx.moveTo(cx, cy - outerRadius * 1.15);
      ctx.lineTo(cx, cy - innerGap);
      ctx.moveTo(cx, cy + innerGap);
      ctx.lineTo(cx, cy + outerRadius * 1.15);
      ctx.stroke();

      ctx.font = `500 10px ${this.fontSans}`;
      ctx.fillStyle = "rgba(252, 165, 165, 0.9)";
      ctx.textAlign = "center";
      ctx.textBaseline = "bottom";
      ctx.fillText("Telrad 0.5° · 2° · 4°", cx, Math.max(78, cy - outerRadius - 8));
    }
    ctx.restore();
  }

  private drawPolarScopeReticle(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    halfFovTan: number,
    nightMode: boolean
  ): void {
    const outerRadius = Math.max(74, Math.min(this.width, this.height) * 0.28);
    const polarisScale = (this.height * Math.tan((0.735 * Math.PI) / 180)) / halfFovTan;
    const polarRadius = Math.max(outerRadius * 0.52, Math.min(outerRadius * 0.82, polarisScale * 0.5));

    ctx.save();
    ctx.strokeStyle = nightMode ? "rgba(248, 113, 113, 0.72)" : "rgba(56, 189, 248, 0.76)";
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.arc(cx, cy, outerRadius, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = nightMode ? "rgba(248, 113, 113, 0.42)" : "rgba(148, 163, 184, 0.48)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, polarRadius, 0, Math.PI * 2);
    ctx.moveTo(cx - outerRadius * 1.06, cy);
    ctx.lineTo(cx + outerRadius * 1.06, cy);
    ctx.moveTo(cx, cy - outerRadius * 1.06);
    ctx.lineTo(cx, cy + outerRadius * 1.06);
    ctx.stroke();

    for (let h = 0; h < 12; h += 1) {
      const a = (h / 12) * Math.PI * 2;
      const tickIn = h % 3 === 0 ? outerRadius - 10 : outerRadius - 5;
      ctx.beginPath();
      ctx.moveTo(cx + Math.sin(a) * tickIn, cy - Math.cos(a) * tickIn);
      ctx.lineTo(cx + Math.sin(a) * outerRadius, cy - Math.cos(a) * outerRadius);
      ctx.stroke();
    }

    ctx.font = `500 10px ${this.fontSans}`;
    ctx.fillStyle = nightMode ? "rgba(252, 165, 165, 0.86)" : "rgba(203, 213, 225, 0.86)";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("12", cx, cy - outerRadius - 11);
    ctx.fillText("6", cx, cy + outerRadius + 11);
    ctx.fillText("3", cx + outerRadius + 11, cy);
    ctx.fillText("9", cx - outerRadius - 11, cy);

    if (this.polarAlignment) {
      const rad = (this.polarAlignment.clockAngleDeg * Math.PI) / 180;
      const px = cx + Math.sin(rad) * polarRadius;
      const py = cy - Math.cos(rad) * polarRadius;
      ctx.fillStyle = nightMode ? "#f87171" : "#fbbf24";
      ctx.beginPath();
      ctx.arc(px, py, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = nightMode ? "#fecaca" : "#fef08a";
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(px, py, 9, 0, Math.PI * 2);
      ctx.stroke();

      const kRad = (this.polarAlignment.kochabAngleDeg * Math.PI) / 180;
      const kx = cx + Math.sin(kRad) * outerRadius;
      const ky = cy - Math.cos(kRad) * outerRadius;
      ctx.fillStyle = nightMode ? "#fca5a5" : "#38bdf8";
      ctx.beginPath();
      ctx.arc(kx, ky, 3.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = nightMode ? "#fca5a5" : "#bae6fd";
      ctx.textBaseline = "bottom";
      ctx.fillText(
        `${this.polarAlignment.poleName} HA ${this.polarAlignment.starHourAngleHours.toFixed(2)}h · Clock ${this.polarAlignment.clockHours.toFixed(1)}h · Pole Alt ${this.polarAlignment.poleAltitudeDeg.toFixed(1)}°`,
        cx,
        Math.max(82, cy - outerRadius - 24)
      );
    }
    ctx.restore();
  }
}
