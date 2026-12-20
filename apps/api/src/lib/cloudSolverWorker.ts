import { parentPort, workerData } from "node:worker_threads";
import { CloudPackManager } from "./cloudPackManager.ts";
import { CloudPlateSolver, type CloudSolveRequestInput } from "./cloudSolver.ts";
import type { ApiEnv } from "./env.ts";

type WorkerRequest =
  | { readonly id: number; readonly kind: "warm" }
  | { readonly id: number; readonly kind: "status" }
  | { readonly id: number; readonly kind: "solve"; readonly input: CloudSolveRequestInput };

if (!parentPort) {
  throw new Error("cloudSolverWorker must be launched as a Node worker thread.");
}

const port = parentPort;
const env = workerData as ApiEnv;
const packManager = new CloudPackManager(env);
const solver = new CloudPlateSolver(packManager);

port.on("message", (msg: WorkerRequest) => {
  void (async () => {
    try {
      if (msg.kind === "warm") {
        await solver.warmBaseline();
        port.postMessage({ id: msg.id, ok: true, result: null, status: solver.getStatus() });
        return;
      }
      if (msg.kind === "status") {
        port.postMessage({ id: msg.id, ok: true, result: solver.getStatus(), status: solver.getStatus() });
        return;
      }
      const result = await solver.solve(msg.input);
      port.postMessage({ id: msg.id, ok: true, result, status: solver.getStatus() });
    } catch (err: unknown) {
      port.postMessage({
        id: msg.id,
        ok: false,
        error: err instanceof Error ? err.message : "Worker execution failed",
        isBusy: err instanceof Error && err.name === "CloudSolverBusyError",
        status: solver.getStatus()
      });
    }
  })();
});
