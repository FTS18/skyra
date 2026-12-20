import { Group, Quaternion, Scene, Vector3, WebGLRenderer } from "three";
import {
  applyAtmosphericRefractionDeg,
  computePolarScopeAlignment,
  computeSkyQuaternion,
  computeSolarAnalemmaPath,
  computeTargetSkyPath,
  FALLBACK_COMET_SEEDS,
  getGalileanMoons,
  getSolarSystemTargets,
  localSiderealTimeHours,
  METEOR_SHOWERS,
  propagateComets,
  raDecToUnitCartesian,
  rotateVecByQuaternion,
  unitCartesianToHorizontal,
  unitCartesianToRaDec,
  type CartesianVec3,
  type CometSeed,
  type CometTarget,
  type DecodedStarCatalog,
  type GalileanMoonTarget,
  type ObserverLocation,
  type QuaternionTuple,
  type SkyCultureMode,
  type SolarSystemTarget,
  type FramingConfig,
  type CameraProjectionModel,
  type TleRecord
} from "@skyra/astro-core";
import { PointerInputController } from "../camera/PointerInputController.ts";
import { SkyraCamera } from "../camera/SkyraCamera.ts";
import {
  LabelRenderer,
  type NamedStarEntry,
  type OffscreenTargetGuide
} from "../labels/LabelRenderer.ts";
import { LodTileManager } from "../lod/LodTileManager.ts";
import { CatalogWorkerClient } from "../workers/CatalogWorkerClient.ts";
import { AtmosphereDome, type GroundMode, type HorizonProfile } from "./AtmosphereDome.ts";
import {
  CommunityAtlasLayer,
  type AtlasPlateFootprint
} from "./CommunityAtlasLayer.ts";
import { ConstellationLayer, type ConstellationCatalogItem } from "./ConstellationLayer.ts";
import { DsoLayer, type DsoCatalogItem } from "./DsoLayer.ts";
import { HipsSurveyLayer, type HipsSurveyBand } from "./HipsSurveyLayer.ts";
import { HorizonOverlay, type GridMode } from "./HorizonOverlay.ts";
import { MilkyWayLayer } from "./MilkyWayLayer.ts";
import { OrreryLayer, type OrreryLabelItem } from "./OrreryLayer.ts";
import {
  PhotoOverlayLayer,
  type PhotoOverlayRenderOptions
} from "./PhotoOverlayLayer.ts";
import { SatelliteController } from "./SatelliteController.ts";
import { SolarSystemLayer } from "./SolarSystemLayer.ts";
import { computeStarLimitingMagnitude, StarLayer } from "./StarLayer.ts";
import { pickSkyObjectAtNdc, type SelectedSkyObject } from "./TargetPicker.ts";
import { TargetPathLayer } from "./TargetPathLayer.ts";
import { TransientEffectsLayer } from "./TransientEffectsLayer.ts";

export type SkyViewMode = "sky" | "orrery";

export interface EngineTelemetry {
  readonly fps: number;
  readonly starCount: number;
  readonly altitudeDeg: number;
  readonly azimuthDeg: number;
  readonly centerRaHours: number;
  readonly centerDecDeg: number;
  readonly fovDeg: number;
  readonly simulationTimeMs: number;
  readonly lstHours: number;
  readonly isDaylight: boolean;
}

export interface SkyraEngineOptions {
  readonly canvas: HTMLCanvasElement;
  readonly labelCanvas?: HTMLCanvasElement;
  readonly tileBaseUrl?: string;
  readonly initialObserver?: ObserverLocation;
  readonly onTelemetry?: (telemetry: EngineTelemetry) => void;
  readonly onSelectObject?: (target: SelectedSkyObject | null) => void;
  readonly onTrackingChange?: (tracking: boolean) => void;
  readonly onCompassCalibrateDelta?: (deltaAzDeg: number) => void;
  readonly onOffscreenGuide?: (guide: OffscreenTargetGuide | null) => void;
}

const DEFAULT_OBSERVER: ObserverLocation = { latitudeDeg: 19.076, longitudeDeg: 72.8777 };
const J2000_UTC_MS = Date.UTC(2000, 0, 1, 12, 0, 0);
const JULIAN_YEAR_MS = 365.25 * 86_400_000;

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export class SkyraEngine {
  private readonly renderer: WebGLRenderer;
  private readonly scene: Scene;
  private readonly skyCamera: SkyraCamera;
  private readonly inputController: PointerInputController;
  private readonly workerClient: CatalogWorkerClient;
  private readonly lodManager = new LodTileManager();
  private readonly labelRenderer: LabelRenderer | null;
  private readonly tileBaseUrl: string;

  private readonly skyGroup = new Group();
  private readonly atmosphereDome = new AtmosphereDome();
  private readonly milkyWayLayer = new MilkyWayLayer();
  private readonly hipsSurveyLayer = new HipsSurveyLayer();
  private readonly photoOverlayLayer = new PhotoOverlayLayer();
  private readonly communityAtlasLayer = new CommunityAtlasLayer();
  private readonly constellationLayer = new ConstellationLayer();
  private readonly dsoLayer = new DsoLayer();
  private readonly horizonOverlay = new HorizonOverlay();
  private readonly solarSystemLayer = new SolarSystemLayer();
  private readonly orreryLayer = new OrreryLayer();
  private readonly starLayer = new StarLayer();
  private readonly targetPathLayer = new TargetPathLayer();
  private readonly transientEffectsLayer = new TransientEffectsLayer();
  private readonly satelliteController: SatelliteController;
  private activePathSpec: {
    readonly targetId: string;
    readonly unitPosition: CartesianVec3;
    readonly accent: "solar" | "deep";
    readonly kind: "diurnal" | "analemma";
  } | null = null;
  private lastPathComputeSimMs = 0;

  private readonly onTelemetry: ((telemetry: EngineTelemetry) => void) | undefined;
  private readonly onSelectObject: ((target: SelectedSkyObject | null) => void) | undefined;
  private readonly onTrackingChange: ((tracking: boolean) => void) | undefined;
  private readonly onCompassCalibrateDelta: ((deltaAzDeg: number) => void) | undefined;
  private readonly onOffscreenGuide: ((guide: OffscreenTargetGuide | null) => void) | undefined;
  private readonly pointerMoveListener: (e: PointerEvent) => void;
  private readonly pointerLeaveListener: () => void;
  private readonly canvasElement: HTMLCanvasElement;
  private readonly scratchSunWorld = new Vector3(0, -0.5, -0.86);
  private readonly scratchNightSunWorld = new Vector3(0, -0.5, -0.86).normalize();
  private readonly scratchLookWorld = new Vector3();
  private readonly scratchInvSkyQuat = new Quaternion();
  private readonly scratchZenithEq = new Vector3(0, 1, 0);
  private readonly namesById = new Map<number, string>();

  private observer: ObserverLocation;
  private simTimeMs = Date.now();
  private timeScale = 1;
  private paused = false;
  private bortleFactor = 0.125;
  private starMagOffset = 0;
  private starBrightnessScale = 1;
  private gridMode: GridMode = "off";
  private viewMode: SkyViewMode = "sky";
  private cachedOrreryLabels: readonly OrreryLabelItem[] = [];
  private constellationsVisible = true;
  private atmosphereVisible = true;
  private arMode = false;
  private gyroActive = false;
  private dsosVisible = true;
  private nightMode = false;
  private horizonProfile: HorizonProfile = "rural";
  private groundMode: GroundMode = "translucent";
  private selectedPlanetId: string | null = null;
  private trackedUnitEq: CartesianVec3 | null = null;
  private lastSolarUpdateMs = 0;
  private cachedTargets: readonly SolarSystemTarget[] = [];
  private cachedGalileanMoons: readonly GalileanMoonTarget[] = [];
  private cachedComets: readonly CometTarget[] = [];
  private cometSeeds: readonly CometSeed[] = FALLBACK_COMET_SEEDS;
  private cachedDsos: readonly DsoCatalogItem[] = [];
  private cachedConstellations: readonly ConstellationCatalogItem[] = [];

  private rafId: number | null = null;
  private lastFrameMs = 0;
  private lastDtSeconds = 0.016;
  private lastTelemetryTime = 0;
  private frameCounter = 0;
  private disposed = false;

  public constructor(options: SkyraEngineOptions) {
    this.observer = options.initialObserver ?? DEFAULT_OBSERVER;
    this.tileBaseUrl =
      options.tileBaseUrl ??
      (typeof window !== "undefined" ? new URL("./data/tiles", window.location.href).href : "./data/tiles");
    this.onTelemetry = options.onTelemetry;
    this.onSelectObject = options.onSelectObject;
    this.onTrackingChange = options.onTrackingChange;
    this.onCompassCalibrateDelta = options.onCompassCalibrateDelta;
    this.onOffscreenGuide = options.onOffscreenGuide;
    this.labelRenderer = options.labelCanvas ? new LabelRenderer(options.labelCanvas) : null;
    this.labelRenderer?.setOffscreenGuideListener(options.onOffscreenGuide);
    this.satelliteController = new SatelliteController(this.labelRenderer);

    this.renderer = new WebGLRenderer({
      canvas: options.canvas,
      antialias: true,
      powerPreference: "high-performance",
      alpha: true
    });
    this.renderer.setClearColor(0x070c18, 1);
    const ratio = Math.min(window.devicePixelRatio, 2);
    this.renderer.setPixelRatio(ratio);
    this.starLayer.setPixelRatio(ratio);
    this.dsoLayer.setPixelRatio(ratio, options.canvas.clientHeight || 800);

    this.scene = new Scene();
    this.skyCamera = new SkyraCamera();
    this.canvasElement = options.canvas;
    this.pointerMoveListener = (e: PointerEvent) => {
      const rect = this.canvasElement.getBoundingClientRect();
      this.labelRenderer?.setPointerScreen(e.clientX - rect.left, e.clientY - rect.top);
    };
    this.pointerLeaveListener = () => {
      this.labelRenderer?.setPointerScreen(null, null);
    };
    this.canvasElement.addEventListener("pointermove", this.pointerMoveListener);
    this.canvasElement.addEventListener("pointerleave", this.pointerLeaveListener);
    this.workerClient = new CatalogWorkerClient({
      onTileLoaded: (tile) => {
        this.lodManager.handleTileLoaded(tile);
      },
      onTileFailed: (key) => {
        this.lodManager.handleTileFailed(key);
      }
    });
    this.inputController = new PointerInputController(options.canvas, {
      onDrag: (dx, dy, height) => {
        if (this.viewMode === "orrery") {
          this.orreryLayer.applyDragDelta(dx, dy, height);
          return;
        }
        if (this.gyroActive) {
          const fovScale = this.skyCamera.threeCamera.fov / Math.max(200, height);
          this.onCompassCalibrateDelta?.(-dx * fovScale);
          return;
        }
        if (this.trackedUnitEq || this.satelliteController.getTrackedHorizontal(this.simTimeMs, this.observer)) {
          this.trackedUnitEq = null;
          this.satelliteController.clearTracking();
          this.onTrackingChange?.(false);
        }
        this.skyCamera.applyDragDelta(dx, dy, height);
      },
      onZoom: (deltaY) => {
        if (this.viewMode === "orrery") {
          this.orreryLayer.applyZoomDelta(deltaY);
          return;
        }
        this.skyCamera.applyZoomDelta(deltaY);
      },
      onPick: (ndcX, ndcY, isTouch) => {
        if (this.viewMode === "orrery") return;
        void this.handlePick(ndcX, ndcY, isTouch);
      },
      onDoubleTap: (ndcX, ndcY, isTouch) => {
        if (this.viewMode === "orrery") return;
        void this.handleDoubleTap(ndcX, ndcY, isTouch);
      }
    });

    this.skyGroup.add(this.milkyWayLayer.mesh);
    this.skyGroup.add(this.hipsSurveyLayer.group);
    this.skyGroup.add(this.photoOverlayLayer.group);
    this.skyGroup.add(this.communityAtlasLayer.group);
    this.skyGroup.add(this.lodManager.group);
    this.skyGroup.add(this.constellationLayer.group);
    this.skyGroup.add(this.solarSystemLayer.group);
    this.skyGroup.add(this.transientEffectsLayer.group);
    this.scene.add(this.atmosphereDome.group);
    this.scene.add(this.skyGroup);
    this.scene.add(this.horizonOverlay.group);
    this.scene.add(this.satelliteController.group);
    this.scene.add(this.targetPathLayer.group);
    this.scene.add(this.orreryLayer.group);

    this.resize(options.canvas.clientWidth, options.canvas.clientHeight);
    this.skyCamera.setSubHorizonUnlocked(this.arMode || this.groundMode !== "solid");
    this.syncSkyState(true, 0);
    this.aimAtEveningShowcase();
  }

  private computeSubHorizonVis(): number {
    if (this.arMode || this.groundMode === "off") return 1.0;
    if (this.groundMode === "translucent") return 0.34;
    return 0.0;
  }

  private isPickingClippedBelowHorizon(): boolean {
    return !this.arMode && this.groundMode === "solid";
  }

  private aimAtEveningShowcase(): void {
    const q = computeSkyQuaternion(new Date(this.simTimeMs), this.observer);
    let bestAz = 135;
    let bestAlt = 24;
    let bestMag = Infinity;

    for (const target of this.cachedTargets) {
      if (target.id === "sun") continue;
      const hor = unitCartesianToHorizontal(rotateVecByQuaternion(q, target.unitPosition));
      if (hor.altitudeDeg >= 8 && hor.altitudeDeg <= 65 && target.magnitude < bestMag) {
        bestMag = target.magnitude;
        bestAz = hor.azimuthDeg;
        bestAlt = Math.max(20, Math.min(34, hor.altitudeDeg - 4));
      }
    }

    this.skyCamera.setHorizontalInstant(bestAlt, bestAz);
  }

  public start(): void {
    if (this.rafId !== null || this.disposed) return;
    const now = performance.now();
    this.lastFrameMs = now;
    this.lastTelemetryTime = now;

    const tick = (frameNow: number): void => {
      if (this.disposed) return;
      const dtSeconds = Math.min(0.1, Math.max(0.001, (frameNow - this.lastFrameMs) / 1000));
      this.lastDtSeconds = dtSeconds;
      this.lastFrameMs = frameNow;
      if (!this.paused) this.simTimeMs += dtSeconds * 1000 * this.timeScale;

      this.syncSkyState(false, frameNow / 1000);
      if (this.viewMode === "orrery") {
        this.cachedOrreryLabels = this.orreryLayer.update(
          this.simTimeMs,
          this.cometSeeds,
          false
        );
        this.renderer.render(this.scene, this.orreryLayer.camera);
        this.labelRenderer?.renderOrreryLabels(
          this.orreryLayer.camera,
          this.cachedOrreryLabels,
          false
        );
      } else {
        this.skyCamera.update(dtSeconds, frameNow);
        this.updateLodTiles();
        this.renderer.render(this.scene, this.skyCamera.threeCamera);
        this.renderLabels();
      }
      this.reportTelemetry(frameNow);
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  public resize(width: number, height: number): void {
    if (width <= 0 || height <= 0 || this.disposed) return;
    this.renderer.setSize(width, height, false);
    this.skyCamera.setAspect(width / height);
    this.orreryLayer.setAspect(width / height);
    const ratio = this.renderer.getPixelRatio();
    this.starLayer.setPixelRatio(ratio);
    this.dsoLayer.setPixelRatio(ratio, height);
    this.labelRenderer?.resize(width, height, ratio);
  }

  public setStarCatalog(catalog: DecodedStarCatalog, namedStars: readonly NamedStarEntry[] = []): void {
    if (this.starLayer.points) this.skyGroup.remove(this.starLayer.points);
    const points = this.starLayer.setCatalog(catalog);
    this.lodManager.setSharedMaterial(this.starLayer.getMaterial());
    this.skyGroup.add(points);
    this.workerClient.indexBaseCatalog(catalog);

    this.namesById.clear();
    for (const s of namedStars) this.namesById.set(s.id, s.name);
    this.labelRenderer?.setNamedStars(namedStars);
    this.syncSkyState(true, performance.now() / 1000);
  }

  public setConstellations(items: readonly ConstellationCatalogItem[]): void {
    this.cachedConstellations = items;
    this.constellationLayer.setConstellations(items);
    this.labelRenderer?.setConstellations(items);
    this.syncEnvironmentVisuals(performance.now() / 1000);
  }

  public selectConstellation(name: string | null): void {
    this.constellationLayer.setSelectedConstellation(name);
    this.labelRenderer?.setSelectedConstellation(name);
    this.syncEnvironmentVisuals(performance.now() / 1000);
  }

  public setDsos(items: readonly DsoCatalogItem[]): void {
    this.cachedDsos = items;
    if (this.dsoLayer.points) this.skyGroup.remove(this.dsoLayer.points);
    const points = this.dsoLayer.setCatalog(items);
    this.skyGroup.add(points);
    this.labelRenderer?.setDsos(items);
    this.syncEnvironmentVisuals(performance.now() / 1000);
  }

  public setObserver(location: ObserverLocation): void {
    this.observer = location;
    this.syncSkyState(true, performance.now() / 1000);
    if (this.activePathSpec) {
      this.refreshActiveTargetPath();
    }
  }

  public setTimeConfig(config: {
    readonly simulationTimeMs?: number;
    readonly timeScale?: number;
    readonly paused?: boolean;
  }): void {
    if (config.simulationTimeMs !== undefined) this.simTimeMs = config.simulationTimeMs;
    if (config.timeScale !== undefined) this.timeScale = config.timeScale;
    if (config.paused !== undefined) this.paused = config.paused;
    this.lastTelemetryTime = 0;
    this.syncSkyState(true, performance.now() / 1000);
  }

  public setCometSeeds(seeds: readonly CometSeed[]): void {
    if (seeds.length === 0) return;
    this.cometSeeds = seeds;
    this.syncSkyState(true, performance.now() / 1000);
  }

  public setGridVisible(visible: boolean): void {
    this.setGridMode(visible ? "altaz" : "off");
  }

  public setGridMode(mode: GridMode): void {
    this.gridMode = mode;
    this.horizonOverlay.setState(
      this.gridMode,
      false,
      this.skyCamera.threeCamera.fov,
      this.skyGroup.quaternion
    );
  }

  public setViewMode(mode: SkyViewMode): void {
    this.viewMode = mode;
    const isOrrery = mode === "orrery";
    this.orreryLayer.group.visible = isOrrery;
    this.atmosphereDome.group.visible = !isOrrery && !this.arMode;
    this.skyGroup.visible = !isOrrery;
    this.horizonOverlay.group.visible = !isOrrery;
    this.satelliteController.group.visible = !isOrrery && this.satelliteController.isEnabled();
    if (isOrrery) {
      this.onOffscreenGuide?.(null);
    }
  }

  public aimAtCelestialPole(): void {
    this.viewMode = "sky";
    this.setViewMode("sky");
    const poleAlt = Math.max(4, Math.abs(this.observer.latitudeDeg));
    const poleAz = this.observer.latitudeDeg >= 0 ? 0 : 180;
    this.skyCamera.flyToHorizontal(poleAlt, poleAz, 5.5);
  }

  public setLabelsVisible(visible: boolean): void {
    this.labelRenderer?.setEnabled(visible);
  }

  public setConstellationsVisible(visible: boolean): void {
    this.constellationsVisible = visible;
    this.syncEnvironmentVisuals(performance.now() / 1000);
  }

  public setConstellationArtVisible(visible: boolean): void {
    this.constellationLayer.setArtVisible(visible);
    this.syncEnvironmentVisuals(performance.now() / 1000);
  }

  public setAtmosphereVisible(visible: boolean): void {
    this.atmosphereVisible = visible;
    this.syncEnvironmentVisuals(performance.now() / 1000);
  }

  public setBortleClass(bortle: number): void {
    this.bortleFactor = Math.max(0, Math.min(1, (bortle - 1) / 8));
    this.syncEnvironmentVisuals(performance.now() / 1000);
  }

  public setStarMagOffset(offset: number): void {
    this.starMagOffset = Math.max(-3.0, Math.min(4.0, offset));
    this.syncEnvironmentVisuals(performance.now() / 1000);
  }

  public setStarBrightnessScale(scale: number): void {
    this.starBrightnessScale = Math.max(0.6, Math.min(1.6, scale));
    this.syncEnvironmentVisuals(performance.now() / 1000);
  }

  public setNightMode(enabled: boolean): void {
    this.nightMode = enabled;
    this.syncEnvironmentVisuals(performance.now() / 1000);
  }

  public setFramingConfig(config: FramingConfig | null): void {
    this.labelRenderer?.setFramingConfig(config);
  }

  public setRightInsetPx(px: number): void {
    this.labelRenderer?.setRightInsetPx(px);
  }

  public setBottomLeftCardReserved(reserved: boolean): void {
    this.labelRenderer?.setBottomLeftCardReserved(reserved);
  }

  public setSkyCulture(culture: SkyCultureMode): void {
    this.constellationLayer.setSkyCulture(culture);
    this.labelRenderer?.setSkyCulture(culture);
    this.syncEnvironmentVisuals(performance.now() / 1000);
  }

  public setHipsSurveyBand(band: HipsSurveyBand): void {
    this.hipsSurveyLayer.setBand(band);
  }

  public setMountCoordinates(raHours: number | null, decDeg: number | null): void {
    if (raHours === null || decDeg === null) {
      this.labelRenderer?.setMountPointer(null);
      return;
    }
    this.labelRenderer?.setMountPointer(raDecToUnitCartesian(raHours, decDeg), "MOUNT");
  }

  public setHorizonProfile(profile: HorizonProfile): void {
    this.horizonProfile = profile;
    this.syncEnvironmentVisuals(performance.now() / 1000);
  }

  public setGroundMode(mode: GroundMode): void {
    this.groundMode = mode;
    this.skyCamera.setSubHorizonUnlocked(this.arMode || this.groundMode !== "solid");
    this.syncSkyState(false, performance.now() / 1000);
  }

  public setArMode(enabled: boolean): void {
    this.arMode = enabled;
    this.renderer.setClearColor(0x070c18, enabled ? 0 : 1);
    this.atmosphereDome.group.visible = !enabled;
    this.skyCamera.setSubHorizonUnlocked(this.arMode || this.groundMode !== "solid");
    this.syncSkyState(false, performance.now() / 1000);
  }

  public setSensorQuaternion(quat: QuaternionTuple | null): void {
    this.gyroActive = quat !== null;
    if (quat) {
      const wasTracking = this.trackedUnitEq !== null || this.satelliteController.isTracking();
      this.trackedUnitEq = null;
      this.satelliteController.clearTracking();
      if (wasTracking) {
        this.onTrackingChange?.(false);
      }
    }
    this.skyCamera.setSensorQuaternion(quat);
  }

  public setTleRecords(records: readonly TleRecord[]): void {
    this.satelliteController.setTleRecords(records, this.simTimeMs, this.observer);
  }

  public setSatellitesVisible(visible: boolean): void {
    this.satelliteController.setEnabled(visible);
    if (!visible) {
      this.onTrackingChange?.(this.trackedUnitEq !== null);
    }
    this.syncEnvironmentVisuals(performance.now() / 1000, true);
  }

  public selectTarget(position: CartesianVec3 | null, label = ""): void {
    this.satelliteController.setSelectedNoradId(null, this.simTimeMs, this.observer);
    if (!position) {
      this.selectedPlanetId = null;
    } else {
      this.selectConstellation(null);
      const matchedPlanet = this.cachedTargets.find((p) => p.name === label);
      this.selectedPlanetId = matchedPlanet ? matchedPlanet.id : null;
    }
    this.labelRenderer?.setSelectedTarget(position, label, false);
    this.syncSkyState(false, performance.now() / 1000);
  }

  public setFovDeg(fovDeg: number): void {
    this.skyCamera.setFovDeg(fovDeg);
  }

  public setTrackedTarget(unitEq: CartesianVec3 | null): void {
    if (unitEq && this.gyroActive) return;
    if (unitEq) this.satelliteController.clearTracking();
    this.trackedUnitEq = unitEq;
    this.onTrackingChange?.(unitEq !== null);
  }

  public setTrackedSatellite(noradId: number | null): void {
    if (noradId !== null && this.gyroActive) return;
    if (noradId !== null) this.trackedUnitEq = null;
    this.satelliteController.setTrackedNoradId(noradId);
    this.onTrackingChange?.(noradId !== null);
  }

  public setSatelliteTrackVisible(visible: boolean): void {
    this.satelliteController.setTrackVisible(visible);
  }

  public setTargetPath(
    spec: {
      readonly targetId: string;
      readonly unitPosition: CartesianVec3;
      readonly accent?: "solar" | "deep";
      readonly kind?: "diurnal" | "analemma";
    } | null
  ): void {
    if (!spec) {
      this.activePathSpec = null;
      this.targetPathLayer.clear();
      this.labelRenderer?.setPathMarkers([], null);
      return;
    }
    this.activePathSpec = {
      targetId: spec.targetId,
      unitPosition: spec.unitPosition,
      accent: spec.accent ?? "deep",
      kind: spec.kind ?? "diurnal"
    };
    this.refreshActiveTargetPath();
  }

  private refreshActiveTargetPath(): void {
    if (!this.activePathSpec) return;
    const points =
      this.activePathSpec.kind === "analemma"
        ? computeSolarAnalemmaPath({
            centerTimeMs: this.simTimeMs,
            observer: this.observer
          })
        : computeTargetSkyPath({
            targetId: this.activePathSpec.targetId,
            unitPosition: this.activePathSpec.unitPosition,
            centerTimeMs: this.simTimeMs,
            observer: this.observer
          });
    this.lastPathComputeSimMs = this.simTimeMs;
    this.targetPathLayer.setPath(points, this.activePathSpec.accent, false);
    this.labelRenderer?.setPathMarkers(points, this.activePathSpec.kind);
  }

  public selectSatelliteByNoradId(
    noradId: number,
    targetFovDeg?: number
  ): SelectedSkyObject | null {
    const selected = this.satelliteController.selectByNoradId(
      noradId,
      this.skyGroup.quaternion,
      this.simTimeMs,
      this.observer
    );
    if (!selected) return null;
    if (!this.arMode) {
      this.skyCamera.flyToHorizontal(
        selected.horizontal.altitudeDeg,
        selected.horizontal.azimuthDeg,
        targetFovDeg
      );
    }
    this.onSelectObject?.(selected);
    return selected;
  }

  public flyToUnitEquatorial(unitEq: CartesianVec3, targetFovDeg?: number): void {
    if (this.arMode) return;
    const qSky = computeSkyQuaternion(new Date(this.simTimeMs), this.observer);
    const hor = unitCartesianToHorizontal(rotateVecByQuaternion(qSky, unitEq));
    this.skyCamera.flyToHorizontal(hor.altitudeDeg, hor.azimuthDeg, targetFovDeg);
  }

  public getSolarSystemTargets(): readonly SolarSystemTarget[] {
    return this.cachedTargets;
  }

  public getComets(): readonly CometTarget[] {
    return this.cachedComets;
  }

  public getConstellations(): readonly ConstellationCatalogItem[] {
    return this.cachedConstellations;
  }

  public getDsos(): readonly DsoCatalogItem[] {
    return this.cachedDsos;
  }

  public setSolvedPhotoOverlay(
    image: CanvasImageSource | null,
    model: CameraProjectionModel | null,
    options: Partial<PhotoOverlayRenderOptions> | number = 0.6
  ): void {
    this.photoOverlayLayer.setZenithEquatorial(this.scratchZenithEq);
    this.photoOverlayLayer.setOverlay(image, model, options);
  }

  public setSolvedPhotoOverlayOptions(options: Partial<PhotoOverlayRenderOptions>): void {
    this.photoOverlayLayer.setOptions(options);
  }

  public setSolvedPhotoOverlayOpacity(opacity: number): void {
    this.photoOverlayLayer.setOpacity(opacity);
  }

  public setSolvedPhotoFootprint(model: CameraProjectionModel | null): void {
    this.photoOverlayLayer.setFootprint(model);
  }

  public setCommunityAtlasFootprints(
    plates: readonly AtlasPlateFootprint[],
    highlightedId: string | null = null
  ): void {
    this.communityAtlasLayer.setFootprints(plates, highlightedId);
  }

  public unprojectClientPointToEq(clientX: number, clientY: number): CartesianVec3 | null {
    if (this.disposed) return null;
    const rect = this.canvasElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = -(((clientY - rect.top) / rect.height) * 2 - 1);
    const rayWorld = new Vector3(ndcX, ndcY, 0.5).unproject(this.skyCamera.threeCamera).normalize();
    this.scratchInvSkyQuat.copy(this.skyGroup.quaternion).invert();
    rayWorld.applyQuaternion(this.scratchInvSkyQuat).normalize();
    return { x: rayWorld.x, y: rayWorld.y, z: rayWorld.z };
  }

  public captureSkySnapshotDataUrl(): string | null {
    if (this.disposed) return null;
    const prevConstellations = this.constellationLayer.group.visible;
    const prevGrid = this.horizonOverlay.group.visible;
    const prevPath = this.targetPathLayer.group.visible;
    const prevSats = this.satelliteController.group.visible;
    const prevPhotoOverlay = this.photoOverlayLayer.group.visible;

    // Strip vector UI overlays so "Test Current Sky" captures a pure optical starfield frame.
    this.constellationLayer.group.visible = false;
    this.horizonOverlay.group.visible = false;
    this.targetPathLayer.group.visible = false;
    this.satelliteController.group.visible = false;
    this.photoOverlayLayer.group.visible = false;

    try {
      this.renderer.render(this.scene, this.skyCamera.threeCamera);
      return this.canvasElement.toDataURL("image/png");
    } finally {
      this.constellationLayer.group.visible = prevConstellations;
      this.horizonOverlay.group.visible = prevGrid;
      this.targetPathLayer.group.visible = prevPath;
      this.satelliteController.group.visible = prevSats;
      this.photoOverlayLayer.group.visible = prevPhotoOverlay;
      this.renderer.render(this.scene, this.skyCamera.threeCamera);
    }
  }

  public dispose(): void {
    this.disposed = true;
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    this.rafId = null;
    this.canvasElement.removeEventListener("pointermove", this.pointerMoveListener);
    this.canvasElement.removeEventListener("pointerleave", this.pointerLeaveListener);
    this.inputController.dispose();
    this.workerClient.dispose();
    this.lodManager.dispose();
    this.starLayer.dispose();
    this.dsoLayer.dispose();
    this.atmosphereDome.dispose();
    this.milkyWayLayer.dispose();
    this.constellationLayer.dispose();
    this.horizonOverlay.dispose();
    this.hipsSurveyLayer.dispose();
    this.photoOverlayLayer.dispose();
    this.communityAtlasLayer.dispose();
    this.solarSystemLayer.dispose();
    this.targetPathLayer.dispose();
    this.orreryLayer.dispose();
    this.transientEffectsLayer.dispose();
    this.satelliteController.dispose();
    this.renderer.dispose();
  }

  private async handlePick(ndcX: number, ndcY: number, isTouch = false): Promise<void> {
    const clipBelowHorizon = this.isPickingClippedBelowHorizon();
    this.skyCamera.threeCamera.updateMatrixWorld();
    const clickRayWorld = new Vector3(ndcX, ndcY, 0.5).unproject(this.skyCamera.threeCamera).normalize();
    if (clipBelowHorizon && clickRayWorld.y < -0.005) {
      return;
    }

    const labelSatNorad = this.labelRenderer?.pickSatelliteAtNdc(ndcX, ndcY) ?? null;
    const labelConstellationName = this.labelRenderer?.pickConstellationAtNdc(ndcX, ndcY) ?? null;

    const daylightFade = this.computeEffectiveDaylightFade();
    const maxMag = computeStarLimitingMagnitude(
      this.skyCamera.threeCamera.fov,
      this.bortleFactor,
      daylightFade,
      this.starMagOffset
    );
    const refractionActive = this.atmosphereVisible && !this.arMode;
    const pickResult = await pickSkyObjectAtNdc(
      ndcX,
      ndcY,
      this.skyCamera.threeCamera,
      this.skyGroup.quaternion,
      this.cachedTargets,
      this.cachedDsos,
      this.satelliteController.getVisibleSatellites(),
      this.namesById,
      this.workerClient,
      maxMag,
      this.cachedComets,
      METEOR_SHOWERS,
      {
        isTouch,
        viewportHeightPx: this.renderer.domElement.clientHeight,
        refractionActive,
        clipBelowHorizon
      }
    );
    if (this.disposed) return;

    const hit = pickResult.object;
    const isDirectSkyHit = hit !== null && pickResult.angularDistanceDeg <= pickResult.coneDeg * 0.45;
    if (labelSatNorad !== null && hit?.kind !== "satellite" && !isDirectSkyHit) {
      const satObj = this.satelliteController.selectByNoradId(
        labelSatNorad,
        this.skyGroup.quaternion,
        this.simTimeMs,
        this.observer
      );
      if (satObj) {
        this.selectedPlanetId = null;
        this.selectConstellation(null);
        this.onSelectObject?.(satObj);
        return;
      }
    }
    if (labelConstellationName && !isDirectSkyHit) {
      const matched = this.cachedConstellations.find(
        (c) => c.name.toLowerCase() === labelConstellationName.toLowerCase()
      );
      if (matched) {
        this.selectedPlanetId = null;
        this.satelliteController.setSelectedNoradId(null, this.simTimeMs, this.observer);
        this.labelRenderer?.setSelectedTarget(matched.center, matched.name, false);
        this.selectConstellation(matched.name);
        const { raHours, decDeg } = unitCartesianToRaDec(matched.center);
        const q = computeSkyQuaternion(new Date(this.simTimeMs), this.observer);
        const horizontal = unitCartesianToHorizontal(rotateVecByQuaternion(q, matched.center));
        this.onSelectObject?.({
          id: `const-${matched.id}`,
          name: matched.name,
          kind: "constellation",
          magnitude: 1.5,
          raHours,
          decDeg,
          horizontal,
          unitPosition: matched.center
        });
        return;
      }
    }

    this.selectConstellation(null);

    if (hit?.kind === "satellite" && hit.noradId !== undefined) {
      this.selectedPlanetId = null;
      this.satelliteController.setSelectedNoradId(hit.noradId, this.simTimeMs, this.observer);
      const liveSat = this.satelliteController.getLiveSelectionState(this.simTimeMs, this.observer);
      this.labelRenderer?.setSelectedTarget(
        liveSat?.unitHorizontal ?? null,
        hit.name,
        true
      );
    } else {
      this.selectedPlanetId = hit?.kind === "planet" ? hit.id : null;
      this.satelliteController.setSelectedNoradId(null, this.simTimeMs, this.observer);
      this.labelRenderer?.setSelectedTarget(hit?.unitPosition ?? null, hit?.name ?? "", false);
    }
    if (hit && this.atmosphereVisible && !this.arMode && hit.kind !== "satellite") {
      this.onSelectObject?.({
        ...hit,
        horizontal: {
          ...hit.horizontal,
          altitudeDeg: applyAtmosphericRefractionDeg(hit.horizontal.altitudeDeg)
        }
      });
      return;
    }
    this.onSelectObject?.(hit);
  }

  private async handleDoubleTap(ndcX: number, ndcY: number, isTouch: boolean): Promise<void> {
    const view = this.skyCamera.getViewState();
    const clipBelowHorizon = this.isPickingClippedBelowHorizon();
    this.skyCamera.threeCamera.updateMatrixWorld();
    const clickRayWorld = new Vector3(ndcX, ndcY, 0.5).unproject(this.skyCamera.threeCamera).normalize();
    const onGround = clipBelowHorizon && clickRayWorld.y < -0.005;
    const labelSatNorad = onGround ? null : (this.labelRenderer?.pickSatelliteAtNdc(ndcX, ndcY) ?? null);
    const daylightFade = this.computeEffectiveDaylightFade();
    const maxMag = computeStarLimitingMagnitude(
      this.skyCamera.threeCamera.fov,
      this.bortleFactor,
      daylightFade,
      this.starMagOffset
    );
    const refractionActive = this.atmosphereVisible && !this.arMode;
    const pickResult = onGround
      ? { object: null, angularDistanceDeg: Number.POSITIVE_INFINITY, coneDeg: 1 }
      : await pickSkyObjectAtNdc(
          ndcX,
          ndcY,
          this.skyCamera.threeCamera,
          this.skyGroup.quaternion,
          this.cachedTargets,
          this.cachedDsos,
          this.satelliteController.getVisibleSatellites(),
          this.namesById,
          this.workerClient,
          maxMag,
          this.cachedComets,
          METEOR_SHOWERS,
          {
            isTouch,
            viewportHeightPx: this.renderer.domElement.clientHeight,
            refractionActive,
            clipBelowHorizon
          }
        );
    if (this.disposed) return;

    const hit = pickResult.object;
    const isDirectSkyHit = hit !== null && pickResult.angularDistanceDeg <= pickResult.coneDeg * 0.45;
    if (labelSatNorad !== null && hit?.kind !== "satellite" && !isDirectSkyHit) {
      const satObj = this.satelliteController.selectByNoradId(
        labelSatNorad,
        this.skyGroup.quaternion,
        this.simTimeMs,
        this.observer
      );
      if (satObj) {
        this.selectedPlanetId = null;
        this.selectConstellation(null);
        const targetFov = Math.max(1.2, Math.min(view.fovDeg * 0.45, 8));
        if (!this.arMode) {
          this.skyCamera.flyToHorizontal(satObj.horizontal.altitudeDeg, satObj.horizontal.azimuthDeg, targetFov);
        }
        this.onSelectObject?.(satObj);
        return;
      }
    }
    if (hit) {
      if (hit.kind === "satellite" && hit.noradId !== undefined) {
        this.selectedPlanetId = null;
        this.satelliteController.setSelectedNoradId(hit.noradId, this.simTimeMs, this.observer);
        const liveSat = this.satelliteController.getLiveSelectionState(this.simTimeMs, this.observer);
        this.labelRenderer?.setSelectedTarget(
          liveSat?.unitHorizontal ?? hit.unitPosition,
          hit.name,
          true
        );
        const targetFov = Math.max(1.2, Math.min(view.fovDeg * 0.45, 8));
        if (!this.arMode) {
          this.skyCamera.flyToHorizontal(hit.horizontal.altitudeDeg, hit.horizontal.azimuthDeg, targetFov);
        }
        this.onSelectObject?.(hit);
        return;
      }
      const alt = refractionActive
        ? applyAtmosphericRefractionDeg(hit.horizontal.altitudeDeg)
        : hit.horizontal.altitudeDeg;
      const targetFov = Math.max(1.2, Math.min(view.fovDeg * 0.45, 8));
      this.selectedPlanetId = hit.kind === "planet" ? hit.id : null;
      this.satelliteController.setSelectedNoradId(null, this.simTimeMs, this.observer);
      this.labelRenderer?.setSelectedTarget(hit.unitPosition, hit.name, false);
      if (!this.arMode) {
        this.skyCamera.flyToHorizontal(alt, hit.horizontal.azimuthDeg, targetFov);
      }
      this.onSelectObject?.({
        ...hit,
        horizontal: { ...hit.horizontal, altitudeDeg: alt }
      });
      return;
    }

    const nextFov = view.fovDeg > 50 ? 26 : view.fovDeg > 14 ? 6 : 78;
    if (this.arMode) return;
    if (this.gyroActive) {
      this.skyCamera.setFovDeg(nextFov);
      return;
    }
    this.skyCamera.flyToHorizontal(view.altitudeDeg, view.azimuthDeg, nextFov);
  }

  private updateLodTiles(): void {
    this.skyCamera.threeCamera.getWorldDirection(this.scratchLookWorld);
    this.scratchInvSkyQuat.copy(this.skyGroup.quaternion).invert();
    this.scratchLookWorld.applyQuaternion(this.scratchInvSkyQuat).normalize();
    const lookEq = {
      x: this.scratchLookWorld.x,
      y: this.scratchLookWorld.y,
      z: this.scratchLookWorld.z
    };
    this.lodManager.update(
      this.skyCamera.threeCamera.fov,
      lookEq,
      this.workerClient,
      this.tileBaseUrl
    );
    const daylightFade = this.computeEffectiveDaylightFade();
    const effectiveBortle = this.atmosphereVisible ? this.bortleFactor : 0.05;
    this.hipsSurveyLayer.update(
      this.skyCamera.threeCamera.fov,
      this.skyCamera.threeCamera.aspect,
      lookEq,
      daylightFade,
      effectiveBortle,
      false,
      this.computeSubHorizonVis()
    );
  }

  private renderLabels(): void {
    if (!this.labelRenderer) return;
    const liveSat = this.satelliteController.getLiveSelectionState(this.simTimeMs, this.observer);
    if (liveSat) {
      this.labelRenderer.setSelectedTarget(liveSat.unitHorizontal, liveSat.name, true);
    } else if (this.selectedPlanetId) {
      const planet = this.cachedTargets.find((p) => p.id === this.selectedPlanetId);
      if (planet) {
        this.labelRenderer.setSelectedTarget(planet.unitPosition, planet.name, false);
      }
    }
    const daylightFade = this.computeEffectiveDaylightFade();
    const simDate = new Date(this.simTimeMs);
    const lst = localSiderealTimeHours(simDate, this.observer.longitudeDeg);
    this.labelRenderer.setPolarAlignment(
      computePolarScopeAlignment(lst, simDate, this.observer.latitudeDeg)
    );
    this.labelRenderer.setMoonProjectionState(this.solarSystemLayer.getMoonSurfaceProjectionState());
    this.labelRenderer.setGalileanMoons(this.solarSystemLayer.getVisibleGalileanMoonEntries());

    const effectiveBortle = this.atmosphereVisible && !this.arMode ? this.bortleFactor : 0.05;
    this.labelRenderer.render(
      this.skyCamera.threeCamera,
      this.skyGroup.quaternion,
      this.cachedTargets,
      daylightFade,
      effectiveBortle,
      this.constellationsVisible,
      this.gridMode !== "off",
      false,
      this.arMode || this.groundMode !== "solid",
      this.cachedComets,
      METEOR_SHOWERS,
      simDate,
      this.starMagOffset,
      !this.arMode && this.groundMode === "translucent"
    );
  }

  private syncSkyState(forceSolarUpdate: boolean, elapsedSeconds: number): void {
    const date = new Date(this.simTimeMs);
    const q = computeSkyQuaternion(date, this.observer);
    this.skyGroup.quaternion.set(q.x, q.y, q.z, q.w);

    if (forceSolarUpdate || Math.abs(this.simTimeMs - this.lastSolarUpdateMs) > 10_000) {
      this.lastSolarUpdateMs = this.simTimeMs;
      this.cachedTargets = getSolarSystemTargets(date, this.observer);
      this.cachedGalileanMoons = getGalileanMoons(date);
      this.cachedComets = propagateComets(date, this.cometSeeds);
      const sunEq = this.cachedTargets.find((t) => t.id === "sun")?.unitPosition;
      if (sunEq) {
        this.transientEffectsLayer.updateComets(this.cachedComets, sunEq);
      }
    }

    if (this.activePathSpec && Math.abs(this.simTimeMs - this.lastPathComputeSimMs) > 1_800_000) {
      this.refreshActiveTargetPath();
    }

    const sun = this.cachedTargets.find((t) => t.id === "sun");
    if (sun) {
      const sunHor = rotateVecByQuaternion(q, sun.unitPosition);
      this.scratchSunWorld.set(sunHor.x, sunHor.y, sunHor.z).normalize();
    }

    this.scratchInvSkyQuat.copy(this.skyGroup.quaternion).invert();
    this.scratchZenithEq.set(0, 1, 0).applyQuaternion(this.scratchInvSkyQuat).normalize();
    this.photoOverlayLayer.setZenithEquatorial(this.scratchZenithEq);
    const refractionActive = this.atmosphereVisible && !this.arMode;
    this.solarSystemLayer.updateTargets(
      this.cachedTargets,
      this.scratchSunWorld,
      false,
      this.skyCamera.threeCamera.fov,
      this.cachedGalileanMoons,
      refractionActive ? this.scratchZenithEq : undefined,
      this.skyGroup.quaternion,
      this.simTimeMs,
      this.computeSubHorizonVis(),
      this.selectedPlanetId,
      this.atmosphereVisible && !this.arMode ? this.bortleFactor : 0.05
    );
    const trackedSat = this.satelliteController.getTrackedHorizontal(this.simTimeMs, this.observer);
    if (trackedSat) {
      this.skyCamera.setHorizontalInstant(trackedSat.altitudeDeg, trackedSat.azimuthDeg);
    } else if (this.trackedUnitEq) {
      const trackedHor = unitCartesianToHorizontal(rotateVecByQuaternion(q, this.trackedUnitEq));
      this.skyCamera.setHorizontalInstant(trackedHor.altitudeDeg, trackedHor.azimuthDeg);
    }
    this.syncEnvironmentVisuals(elapsedSeconds, forceSolarUpdate);
  }

  private computeEffectiveDaylightFade(): number {
    if (this.arMode || !this.atmosphereVisible || this.nightMode) {
      return 0;
    }
    return smoothstep(-0.18, 0.08, this.scratchSunWorld.y);
  }

  private syncEnvironmentVisuals(elapsedSeconds: number, forceSatTick = false): void {
    const daylightFade = this.computeEffectiveDaylightFade();
    const effectiveBortle = this.atmosphereVisible && !this.arMode ? this.bortleFactor : 0.05;
    const milkyWayZoomFade = smoothstep(8.0, 26.0, this.skyCamera.threeCamera.fov);
    // Wash out the Milky Way entirely at Bortle 8-9.
    const milkyWayBortle = Math.max(0, 1 - smoothstep(0.06, 0.80, effectiveBortle));
    const milkyWayVisibility = this.arMode
      ? 0.2 * milkyWayZoomFade
      : (1 - daylightFade) * milkyWayBortle * milkyWayZoomFade;
    const subHorizonVis = this.computeSubHorizonVis();
    const effectiveGroundMode = this.arMode ? "off" : this.groundMode;
    const isDaylightNow = this.scratchSunWorld.y > -0.18;
    const skySunDir =
      this.nightMode && isDaylightNow ? this.scratchNightSunWorld : this.scratchSunWorld;
    this.atmosphereDome.update(
      skySunDir,
      this.bortleFactor,
      this.atmosphereVisible && !this.arMode,
      false,
      this.horizonProfile,
      1,
      effectiveGroundMode
    );
    this.milkyWayLayer.update(milkyWayVisibility, false, subHorizonVis);
    this.constellationLayer.update(
      this.constellationsVisible,
      daylightFade,
      false,
      subHorizonVis,
      effectiveBortle
    );
    this.horizonOverlay.setState(
      this.gridMode,
      false,
      this.skyCamera.threeCamera.fov,
      this.skyGroup.quaternion,
      subHorizonVis
    );
    this.dsoLayer.updateUniforms(
      this.dsosVisible,
      this.skyCamera.threeCamera.fov,
      daylightFade,
      effectiveBortle,
      false,
      subHorizonVis
    );
    const epochYears = (this.simTimeMs - J2000_UTC_MS) / JULIAN_YEAR_MS;
    this.starLayer.updateUniforms(
      this.skyCamera.threeCamera.fov,
      daylightFade,
      effectiveBortle,
      elapsedSeconds,
      false,
      subHorizonVis,
      this.atmosphereVisible && !this.arMode,
      epochYears,
      this.starMagOffset,
      this.starBrightnessScale
    );
    this.transientEffectsLayer.tick(
      daylightFade,
      effectiveBortle,
      false,
      new Date(this.simTimeMs),
      this.skyGroup.quaternion,
      this.lastDtSeconds
    );
    this.satelliteController.tick(
      forceSatTick,
      this.simTimeMs,
      this.observer,
      this.skyCamera.threeCamera.fov,
      daylightFade,
      false
    );
  }

  private reportTelemetry(now: number): void {
    this.frameCounter += 1;
    const elapsed = now - this.lastTelemetryTime;
    if (elapsed < 250) return;
    const fps = Math.round((this.frameCounter * 1000) / elapsed);
    this.frameCounter = 0;
    this.lastTelemetryTime = now;

    const view = this.skyCamera.getViewState();
    this.skyCamera.threeCamera.getWorldDirection(this.scratchLookWorld);
    this.scratchInvSkyQuat.copy(this.skyGroup.quaternion).invert();
    this.scratchLookWorld.applyQuaternion(this.scratchInvSkyQuat).normalize();
    const lookEq = unitCartesianToRaDec({
      x: this.scratchLookWorld.x,
      y: this.scratchLookWorld.y,
      z: this.scratchLookWorld.z
    });
    this.onTelemetry?.({
      fps,
      starCount: this.starLayer.count + this.lodManager.getLoadedStarCount(),
      altitudeDeg: view.altitudeDeg,
      azimuthDeg: view.azimuthDeg,
      centerRaHours: lookEq.raHours,
      centerDecDeg: lookEq.decDeg,
      fovDeg: view.fovDeg,
      simulationTimeMs: this.simTimeMs,
      lstHours: localSiderealTimeHours(new Date(this.simTimeMs), this.observer.longitudeDeg),
      isDaylight: this.scratchSunWorld.y > -0.18
    });
  }
}
