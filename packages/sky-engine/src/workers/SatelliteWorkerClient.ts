import type { ObserverLocation, TleRecord } from "@skyra/astro-core";
import type {
  SatelliteWorkerRequest,
  SatelliteWorkerResponse
} from "./satelliteProtocol.ts";

export class SatelliteWorkerClient {
  private readonly worker: Worker;
  private readonly onPropagated: (result: SatelliteWorkerResponse) => void;
  private inFlight = false;
  private pending: { readonly simTimeMs: number; readonly observer: ObserverLocation } | null = null;
  private disposed = false;

  public constructor(onPropagated: (result: SatelliteWorkerResponse) => void) {
    this.onPropagated = onPropagated;
    this.worker = new Worker(
      new URL("./satellite.worker.ts", import.meta.url),
      { type: "module" }
    );
    this.worker.addEventListener("message", this.handleMessage);
  }

  public loadTles(records: readonly TleRecord[]): void {
    if (this.disposed) return;
    const msg: SatelliteWorkerRequest = { type: "LOAD_TLES", records };
    this.worker.postMessage(msg);
  }

  public propagate(simTimeMs: number, observer: ObserverLocation): void {
    if (this.disposed) return;
    if (this.inFlight) {
      this.pending = { simTimeMs, observer };
      return;
    }
    this.inFlight = true;
    const msg: SatelliteWorkerRequest = { type: "PROPAGATE", simTimeMs, observer };
    this.worker.postMessage(msg);
  }

  public dispose(): void {
    this.disposed = true;
    this.pending = null;
    this.worker.removeEventListener("message", this.handleMessage);
    this.worker.terminate();
  }

  private readonly handleMessage = (e: MessageEvent<SatelliteWorkerResponse>): void => {
    this.inFlight = false;
    this.onPropagated(e.data);
    if (this.pending && !this.disposed) {
      const next = this.pending;
      this.pending = null;
      this.propagate(next.simTimeMs, next.observer);
    }
  };
}
