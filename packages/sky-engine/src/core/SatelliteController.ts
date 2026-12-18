import type { Group, Quaternion } from "three";
import {
  computeOrbitalTrackWithShadow,
  propagateSatelliteAt,
  twoline2satrec,
  type CartesianVec3,
  type HorizontalCoords,
  type ObserverLocation,
  type SatRec,
  type TleRecord
} from "@skyra/astro-core";
import type { LabelRenderer } from "../labels/LabelRenderer.ts";
import { SatelliteWorkerClient } from "../workers/SatelliteWorkerClient.ts";
import type { SatelliteVisibleEntry } from "../workers/satelliteProtocol.ts";
import { SatelliteLayer } from "./SatelliteLayer.ts";
import { buildSelectedSatellite, type SelectedSkyObject } from "./TargetPicker.ts";

interface IndexedTle {
  readonly record: TleRecord;
  satrec: SatRec | null;
}

const WORKER_INTERVAL_MS = 250;
const TRACK_ARC_INTERVAL_MS = 1000;
const SIM_JUMP_THRESHOLD_MS = 2500;

export class SatelliteController {
  public readonly layer = new SatelliteLayer();
  private readonly workerClient: SatelliteWorkerClient;
  private readonly tleByNorad = new Map<number, IndexedTle>();

  private visibleEntries: readonly SatelliteVisibleEntry[] = [];
  private enabled = true;
  private selectedNoradId: number | null = null;
  private trackedNoradId: number | null = null;
  private lastPropagateWallMs = 0;
  private lastPropagateSimMs = 0;
  private lastTrackWallMs = 0;
  private lastNightMode = false;
  private disposed = false;

  public constructor(private readonly labelRenderer: LabelRenderer | null) {
    this.workerClient = new SatelliteWorkerClient((response) => {
      if (this.disposed) return;
      this.visibleEntries = response.visibleEntries;
      this.layer.updateSwarm(response.visibleCount, response.positions, response.categories);
      this.labelRenderer?.setSatellites(this.visibleEntries, this.enabled);
    });
  }

  public get group(): Group {
    return this.layer.group;
  }

  public getVisibleSatellites(): readonly SatelliteVisibleEntry[] {
    return this.enabled ? this.visibleEntries : [];
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.labelRenderer?.setSatellites(this.visibleEntries, enabled);
    if (!enabled) {
      this.trackedNoradId = null;
    }
  }

  private getOrCompileSatrec(entry: IndexedTle): SatRec {
    if (!entry.satrec) {
      entry.satrec = twoline2satrec(entry.record.line1, entry.record.line2);
    }
    return entry.satrec;
  }

  public setTleRecords(
    records: readonly TleRecord[],
    simTimeMs: number,
    observer: ObserverLocation
  ): void {
    this.tleByNorad.clear();
    for (const record of records) {
      this.tleByNorad.set(record.noradId, {
        record,
        satrec: null
      });
    }
    this.workerClient.loadTles(records);
    this.forcePropagate(simTimeMs, observer);
  }

  public setSelectedNoradId(
    noradId: number | null,
    simTimeMs: number,
    observer: ObserverLocation
  ): void {
    this.selectedNoradId = noradId;
    if (noradId === null) {
      this.layer.setOrbitalTrack([]);
      return;
    }
    this.refreshOrbitalTrack(noradId, simTimeMs, observer);
  }

  public setTrackedNoradId(noradId: number | null): void {
    this.trackedNoradId = noradId;
  }

  public setTrackVisible(visible: boolean): void {
    this.layer.setTrackVisible(visible);
  }

  public clearTracking(): void {
    this.trackedNoradId = null;
  }

  public isTracking(): boolean {
    return this.trackedNoradId !== null;
  }

  public getTrackedHorizontal(
    simTimeMs: number,
    observer: ObserverLocation
  ): HorizontalCoords | null {
    if (this.trackedNoradId === null) return null;
    const entry = this.tleByNorad.get(this.trackedNoradId);
    if (!entry) return null;
    const state = propagateSatelliteAt(this.getOrCompileSatrec(entry), new Date(simTimeMs), observer);
    return state ? { altitudeDeg: state.altitudeDeg, azimuthDeg: state.azimuthDeg } : null;
  }

  public getLiveSelectionState(
    simTimeMs: number,
    observer: ObserverLocation
  ): { readonly name: string; readonly unitHorizontal: CartesianVec3 } | null {
    if (this.selectedNoradId === null) return null;
    const entry = this.tleByNorad.get(this.selectedNoradId);
    if (!entry) return null;
    const state = propagateSatelliteAt(this.getOrCompileSatrec(entry), new Date(simTimeMs), observer);
    if (!state) return null;
    return { name: entry.record.name, unitHorizontal: state.unitHorizontal };
  }

  public selectByNoradId(
    noradId: number,
    skyQuat: Quaternion,
    simTimeMs: number,
    observer: ObserverLocation
  ): SelectedSkyObject | null {
    const entry = this.tleByNorad.get(noradId);
    if (!entry) return null;
    const state = propagateSatelliteAt(this.getOrCompileSatrec(entry), new Date(simTimeMs), observer);
    if (!state) return null;

    this.setSelectedNoradId(noradId, simTimeMs, observer);
    this.labelRenderer?.setSelectedTarget(state.unitHorizontal, entry.record.name, true);

    const visibleEntry: SatelliteVisibleEntry = {
      noradId,
      name: entry.record.name,
      category: entry.record.category,
      altitudeDeg: state.altitudeDeg,
      azimuthDeg: state.azimuthDeg,
      rangeKm: state.rangeKm,
      orbitHeightKm: state.orbitHeightKm,
      speedKmS: state.speedKmS,
      isSunlit: state.isSunlit,
      unitHorizontal: state.unitHorizontal
    };
    return buildSelectedSatellite(visibleEntry, skyQuat);
  }

  public tick(
    force: boolean,
    simTimeMs: number,
    observer: ObserverLocation,
    fovDeg: number,
    daylightFade: number,
    nightMode: boolean
  ): void {
    const nightChanged = nightMode !== this.lastNightMode;
    this.lastNightMode = nightMode;
    this.layer.updateUniforms(this.enabled, fovDeg, daylightFade, nightMode);
    if (!this.enabled || this.tleByNorad.size === 0) return;

    const nowWallMs = performance.now();
    const simJumped = Math.abs(simTimeMs - this.lastPropagateSimMs) > SIM_JUMP_THRESHOLD_MS;
    if (force || simJumped || nowWallMs - this.lastPropagateWallMs >= WORKER_INTERVAL_MS) {
      this.forcePropagate(simTimeMs, observer);
    }

    if (
      this.selectedNoradId !== null &&
      (force || nightChanged || simJumped || nowWallMs - this.lastTrackWallMs >= TRACK_ARC_INTERVAL_MS)
    ) {
      this.refreshOrbitalTrack(this.selectedNoradId, simTimeMs, observer);
    }
  }

  public dispose(): void {
    this.disposed = true;
    this.workerClient.dispose();
    this.layer.dispose();
  }

  private forcePropagate(simTimeMs: number, observer: ObserverLocation): void {
    this.lastPropagateWallMs = performance.now();
    this.lastPropagateSimMs = simTimeMs;
    this.workerClient.propagate(simTimeMs, observer);
  }

  private refreshOrbitalTrack(
    noradId: number,
    simTimeMs: number,
    observer: ObserverLocation
  ): void {
    const entry = this.tleByNorad.get(noradId);
    if (!entry) {
      this.layer.setOrbitalTrack([]);
      return;
    }
    this.lastTrackWallMs = performance.now();
    const track = computeOrbitalTrackWithShadow(entry.record, new Date(simTimeMs), observer, 15, 10, -8);
    this.layer.setOrbitalTrack(track.points, track.sunlitFlags, this.lastNightMode);
  }
}
