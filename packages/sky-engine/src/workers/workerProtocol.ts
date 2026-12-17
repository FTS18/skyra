import type { CartesianVec3 } from "@skyra/astro-core";

export interface PickedStarResult {
  readonly id: number;
  readonly raHours: number;
  readonly decDeg: number;
  readonly magnitude: number;
  readonly bvColor: number;
  readonly unitPosition: CartesianVec3;
}

export type WorkerRequest =
  | {
      readonly type: "INDEX_BASE";
      readonly positions: Float32Array;
      readonly magnitudes: Float32Array;
      readonly bvColors: Float32Array;
      readonly ids: Uint32Array;
    }
  | {
      readonly type: "LOAD_TILE";
      readonly key: string;
      readonly url: string;
    }
  | {
      readonly type: "PICK_CONE";
      readonly requestId: number;
      readonly rayEq: CartesianVec3;
      readonly coneDeg: number;
      readonly maxMagnitude: number;
    };

export type WorkerResponse =
  | {
      readonly type: "TILE_LOADED";
      readonly key: string;
      readonly count: number;
      readonly positions: Float32Array;
      readonly velocities: Float32Array;
      readonly magnitudes: Float32Array;
      readonly bvColors: Float32Array;
    }
  | {
      readonly type: "TILE_FAILED";
      readonly key: string;
    }
  | {
      readonly type: "PICK_RESULT";
      readonly requestId: number;
      readonly star: PickedStarResult | null;
    };
