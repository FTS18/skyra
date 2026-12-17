import type {
  CartesianVec3,
  ObserverLocation,
  SatelliteCategory,
  TleRecord
} from "@skyra/astro-core";

export interface SatelliteVisibleEntry {
  readonly noradId: number;
  readonly name: string;
  readonly category: SatelliteCategory;
  readonly altitudeDeg: number;
  readonly azimuthDeg: number;
  readonly rangeKm: number;
  readonly orbitHeightKm: number;
  readonly speedKmS: number;
  readonly isSunlit: boolean;
  readonly unitHorizontal: CartesianVec3;
}

export type SatelliteWorkerRequest =
  | {
      readonly type: "LOAD_TLES";
      readonly records: readonly TleRecord[];
    }
  | {
      readonly type: "PROPAGATE";
      readonly simTimeMs: number;
      readonly observer: ObserverLocation;
    };

export type SatelliteWorkerResponse = {
  readonly type: "PROPAGATED";
  readonly totalCount: number;
  readonly visibleCount: number;
  readonly positions: Float32Array;
  readonly categories: Float32Array;
  readonly visibleEntries: readonly SatelliteVisibleEntry[];
};
