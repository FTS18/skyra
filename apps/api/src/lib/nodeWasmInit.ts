import { readFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { registerWasmAstrometryKernel, type WasmAstrometryKernel } from "@skyra/astro-core";

interface GeneratedWasmModule {
  readonly initSync?: (arg: { readonly module: Buffer | Uint8Array }) => {
    readonly memory: { readonly buffer: ArrayBufferLike };
  };
  readonly load_kd_tree?: WasmAstrometryKernel["load_kd_tree"];
  readonly attach_verifier_data?: WasmAstrometryKernel["attach_verifier_data"];
  readonly unload_kd_tree?: WasmAstrometryKernel["unload_kd_tree"];
  readonly get_out_ptr?: WasmAstrometryKernel["get_out_ptr"];
  readonly query_loaded_kd_tree_4d_ptr?: WasmAstrometryKernel["query_loaded_kd_tree_4d_ptr"];
  readonly query_and_verify_quad_candidates_ptr?: WasmAstrometryKernel["query_and_verify_quad_candidates_ptr"];
}

let initPromise: Promise<boolean> | null = null;

/**
 * Loads the Rust/WASM astrometry kernel inside Node using initSync so the cloud solver
 * matches the browser worker's 4D KD-tree and candidate verification throughput.
 */
export function ensureNodeWasmKernel(pkgDir: string): Promise<boolean> {
  if (initPromise) return initPromise;
  initPromise = (async (): Promise<boolean> => {
    try {
      const jsPath = path.join(pkgDir, "skyra_wasm_astrometry.js");
      const wasmPath = path.join(pkgDir, "skyra_wasm_astrometry_bg.wasm");
      const wasmBytes = await readFile(wasmPath);
      const mod = (await import(pathToFileURL(jsPath).href)) as GeneratedWasmModule;
      if (
        typeof mod.initSync !== "function" ||
        typeof mod.load_kd_tree !== "function" ||
        typeof mod.unload_kd_tree !== "function" ||
        typeof mod.get_out_ptr !== "function" ||
        typeof mod.query_loaded_kd_tree_4d_ptr !== "function"
      ) {
        console.warn("[skyra-api] Incomplete WASM bindings; using TypeScript solver.");
        registerWasmAstrometryKernel(null);
        return false;
      }
      const instance = mod.initSync({ module: wasmBytes });
      registerWasmAstrometryKernel({
        memory: instance.memory,
        load_kd_tree: mod.load_kd_tree,
        ...(mod.attach_verifier_data ? { attach_verifier_data: mod.attach_verifier_data } : {}),
        unload_kd_tree: mod.unload_kd_tree,
        get_out_ptr: mod.get_out_ptr,
        query_loaded_kd_tree_4d_ptr: mod.query_loaded_kd_tree_4d_ptr,
        ...(mod.query_and_verify_quad_candidates_ptr
          ? { query_and_verify_quad_candidates_ptr: mod.query_and_verify_quad_candidates_ptr }
          : {})
      });
      return true;
    } catch (err: unknown) {
      console.warn("[skyra-api] WASM kernel unavailable in Node, falling back to TS:", err);
      registerWasmAstrometryKernel(null);
      return false;
    }
  })();
  return initPromise;
}
