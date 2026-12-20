/* tslint:disable */
/* eslint-disable */

/**
 * Attaches catalog unit vectors and quad topology to a loaded slot so candidate scale checks,
 * Horn's 4-star quaternion fit, and 4-corner reprojection run natively inside WASM.
 */
export function attach_verifier_data(slot: number, stars_xyz: Float32Array | number[], quad_star_ids: Uint32Array | number[], quad_diams: Float32Array | number[]): boolean;

/**
 * Returns the linear-memory pointer to the shared pre-allocated output scratch buffer.
 * Callers read `count` i32 values directly via `new Int32Array(wasmMemory.buffer, ptr, count)`.
 */
export function get_out_ptr(): number;

/**
 * Uploads a SKQI v1/v2 4D KD-tree once into WASM linear memory so per-quad ball queries
 * perform zero buffer copies across the JS/WASM boundary.
 */
export function load_kd_tree(slot: number, tier_roots: Int32Array | number[], split_dim: Uint8Array | number[], split_val: Float32Array | number[], left: Int32Array | number[], right: Int32Array | number[], leaf_quad_ids: Int32Array | number[], quad_coords: Float32Array | number[]): void;

/**
 * Runs the 4D KD-tree query, FOV scale bounds check, Horn 4-star quaternion fit, and
 * 4-corner reprojection gate entirely inside WASM, writing surviving quad IDs to `OUT_BUF`.
 * Returns `usize::MAX` if verifier star topology has not been attached to `slot`.
 */
export function query_and_verify_quad_candidates_ptr(slot: number, tier_idx: number, q0: number, q1: number, q2: number, q3: number, radius: number, max_results: number, img_ax: number, img_ay: number, img_bx: number, img_by: number, img_cx: number, img_cy: number, img_dx: number, img_dy: number, width: number, height: number, parity_i32: number, proj_kind: number, pass_fov_deg: number, hint_fov_deg: number, hint_tol_ratio: number, tier_min_fov: number, tier_max_fov: number, q_err_limit: number): number;

/**
 * Zero-alloc 4D Euclidean ball query writing hits directly into the shared WASM scratch buffer.
 */
export function query_loaded_kd_tree_4d_ptr(slot: number, tier_idx: number, q0: number, q1: number, q2: number, q3: number, radius: number, max_results: number): number;

export function unload_kd_tree(slot: number): void;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly attach_verifier_data: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => number;
    readonly get_out_ptr: () => number;
    readonly load_kd_tree: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number, j: number, k: number, l: number, m: number, n: number, o: number) => void;
    readonly query_and_verify_quad_candidates_ptr: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number, j: number, k: number, l: number, m: number, n: number, o: number, p: number, q: number, r: number, s: number, t: number, u: number, v: number, w: number, x: number, y: number, z: number) => number;
    readonly query_loaded_kd_tree_4d_ptr: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number) => number;
    readonly unload_kd_tree: (a: number) => void;
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
