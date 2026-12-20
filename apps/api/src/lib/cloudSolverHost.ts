import { Worker } from "node:worker_threads";
import {
  CloudSolverBusyError,
  type CloudSolveRequestInput,
  type CloudSolveResponsePayload,
  type CloudSolverService,
  type CloudSolverStatus
} from "./cloudSolver.ts";
import type { ApiEnv } from "./env.ts";

const MAX_QUEUE_DEPTH = 12;

interface PendingRpc {
  readonly resolve: (value: unknown) => void;
  readonly reject: (reason: unknown) => void;
}

interface WorkerResponseMessage {
  readonly id: number;
  readonly ok: boolean;
  readonly result?: unknown;
  readonly error?: string;
  readonly isBusy?: boolean;
  readonly status?: CloudSolverStatus;
}

/**
 * Isolates heavy WASM/JS plate solving onto a dedicated Node worker thread so
 * HTTP health probes and gallery/TLE requests on the main event loop never stall.
 */
export class ThreadedCloudPlateSolver implements CloudSolverService {
  private readonly env: ApiEnv;
  private worker: Worker | null = null;
  private nextId = 1;
  private queuedCount = 0;
  private closing = false;
  private warmPromise: Promise<void> | null = null;
  private readonly pending = new Map<number, PendingRpc>();
  private cachedStatus: CloudSolverStatus;

  public constructor(env: ApiEnv) {
    this.env = env;
    this.cachedStatus = {
      available: true,
      wasmActive: false,
      queuedCount: 0,
      heapUsedMb: 0,
      rssMb: 0,
      cachedSmallPacks: [],
      residentHeavyPacks: [],
      diskPacks: [],
      enabledPacks: [],
      packBaseUrlConfigured: Boolean(env.SKYRA_PACK_BASE_URL),
      lruMax: env.SKYRA_PACK_LRU_MAX
    };
  }

  private ensureWorker(): Worker {
    if (this.worker) return this.worker;
    const workerUrl = new URL("./cloudSolverWorker.ts", import.meta.url);
    const worker = new Worker(workerUrl, {
      workerData: this.env,
      execArgv: process.execArgv.slice()
    });
    worker.on("message", (msg: WorkerResponseMessage) => {
      if (msg.status) {
        this.cachedStatus = { ...msg.status, queuedCount: this.queuedCount };
      }
      const inflight = this.pending.get(msg.id);
      if (!inflight) return;
      this.pending.delete(msg.id);
      if (msg.ok) {
        inflight.resolve(msg.result);
      } else {
        inflight.reject(msg.isBusy ? new CloudSolverBusyError() : new Error(msg.error ?? "Cloud solver failed"));
      }
    });
    worker.on("error", (err) => {
      this.failAllPending(err);
      this.worker = null;
      this.warmPromise = null;
    });
    worker.on("exit", (code) => {
      if (!this.closing) {
        this.failAllPending(new Error(`Cloud solver worker exited unexpectedly (${String(code)})`));
      }
      this.worker = null;
      this.warmPromise = null;
    });
    this.worker = worker;
    return worker;
  }

  private failAllPending(reason: unknown): void {
    for (const entry of this.pending.values()) {
      entry.reject(reason);
    }
    this.pending.clear();
  }

  private callWorker<T>(payload: { readonly kind: "warm" | "status" | "solve"; readonly input?: CloudSolveRequestInput }): Promise<T> {
    const worker = this.ensureWorker();
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, {
        resolve: resolve as (v: unknown) => void,
        reject
      });
      worker.postMessage({ id, ...payload });
    });
  }

  public warmBaseline(): Promise<void> {
    if (!this.warmPromise) {
      this.warmPromise = this.callWorker<null>({ kind: "warm" }).then(() => undefined);
    }
    return this.warmPromise;
  }

  public getStatus(): CloudSolverStatus {
    const mem = process.memoryUsage();
    return {
      ...this.cachedStatus,
      queuedCount: this.queuedCount,
      heapUsedMb: this.cachedStatus.heapUsedMb || Math.round(mem.heapUsed / (1024 * 1024)),
      rssMb: this.cachedStatus.rssMb || Math.round(mem.rss / (1024 * 1024))
    };
  }

  public async solve(input: CloudSolveRequestInput): Promise<CloudSolveResponsePayload> {
    if (this.queuedCount >= MAX_QUEUE_DEPTH) {
      throw new CloudSolverBusyError();
    }
    this.queuedCount += 1;
    try {
      await this.warmBaseline();
      return await this.callWorker<CloudSolveResponsePayload>({ kind: "solve", input });
    } finally {
      this.queuedCount = Math.max(0, this.queuedCount - 1);
    }
  }

  public async close(): Promise<void> {
    this.closing = true;
    const worker = this.worker;
    this.worker = null;
    this.failAllPending(new Error("Cloud solver shut down"));
    if (worker) {
      await worker.terminate();
    }
  }
}
