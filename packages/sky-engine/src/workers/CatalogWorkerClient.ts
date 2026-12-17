import type { CartesianVec3, DecodedStarCatalog } from "@skyra/astro-core";
import type {
  PickedStarResult,
  WorkerRequest,
  WorkerResponse
} from "./workerProtocol.ts";

export interface TilePayload {
  readonly key: string;
  readonly count: number;
  readonly positions: Float32Array;
  readonly velocities: Float32Array;
  readonly magnitudes: Float32Array;
  readonly bvColors: Float32Array;
}

export interface CatalogWorkerCallbacks {
  readonly onTileLoaded: (tile: TilePayload) => void;
  readonly onTileFailed: (key: string) => void;
}

export class CatalogWorkerClient {
  private readonly worker: Worker;
  private readonly callbacks: CatalogWorkerCallbacks;
  private readonly pendingPicks = new Map<
    number,
    (star: PickedStarResult | null) => void
  >();
  private nextRequestId = 1;
  private disposed = false;

  public constructor(callbacks: CatalogWorkerCallbacks) {
    this.callbacks = callbacks;
    this.worker = new Worker(
      new URL("./skyCatalog.worker.ts", import.meta.url),
      { type: "module" }
    );
    this.worker.addEventListener("message", this.handleMessage);
  }

  public indexBaseCatalog(catalog: DecodedStarCatalog): void {
    if (this.disposed) return;
    const positions = new Float32Array(catalog.positions);
    const magnitudes = new Float32Array(catalog.magnitudes);
    const bvColors = new Float32Array(catalog.bvColors);
    const ids = new Uint32Array(catalog.ids);

    const msg: WorkerRequest = {
      type: "INDEX_BASE",
      positions,
      magnitudes,
      bvColors,
      ids
    };
    this.worker.postMessage(msg, [
      positions.buffer,
      magnitudes.buffer,
      bvColors.buffer,
      ids.buffer
    ]);
  }

  public loadTile(key: string, url: string): void {
    if (this.disposed) return;
    const msg: WorkerRequest = { type: "LOAD_TILE", key, url };
    this.worker.postMessage(msg);
  }

  public pickCone(
    rayEq: CartesianVec3,
    coneDeg: number,
    maxMagnitude: number
  ): Promise<PickedStarResult | null> {
    if (this.disposed) return Promise.resolve(null);
    const requestId = this.nextRequestId;
    this.nextRequestId += 1;

    return new Promise((resolve) => {
      this.pendingPicks.set(requestId, resolve);
      const msg: WorkerRequest = {
        type: "PICK_CONE",
        requestId,
        rayEq,
        coneDeg,
        maxMagnitude
      };
      this.worker.postMessage(msg);
    });
  }

  public dispose(): void {
    this.disposed = true;
    for (const resolve of this.pendingPicks.values()) {
      resolve(null);
    }
    this.pendingPicks.clear();
    this.worker.removeEventListener("message", this.handleMessage);
    this.worker.terminate();
  }

  private readonly handleMessage = (e: MessageEvent<WorkerResponse>): void => {
    const msg = e.data;
    if (msg.type === "TILE_LOADED") {
      this.callbacks.onTileLoaded(msg);
      return;
    }
    if (msg.type === "TILE_FAILED") {
      this.callbacks.onTileFailed(msg.key);
      return;
    }
    const resolve = this.pendingPicks.get(msg.requestId);
    if (!resolve) return;
    this.pendingPicks.delete(msg.requestId);
    resolve(msg.star);
  };
}
