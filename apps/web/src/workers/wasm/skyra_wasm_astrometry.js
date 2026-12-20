/* @ts-self-types="./skyra_wasm_astrometry.d.ts" */

/**
 * Attaches catalog unit vectors and quad topology to a loaded slot so candidate scale checks,
 * Horn's 4-star quaternion fit, and 4-corner reprojection run natively inside WASM.
 * @param {number} slot
 * @param {Float32Array | number[]} stars_xyz
 * @param {Uint32Array | number[]} quad_star_ids
 * @param {Float32Array | number[]} quad_diams
 * @returns {boolean}
 */
export function attach_verifier_data(slot, stars_xyz, quad_star_ids, quad_diams) {
    const val4 = +slot;
    let ptr0, len0, ptr1, len1, ptr2, len2;
    try {
        ptr0 = passArrayF32ToWasm0(stars_xyz, wasm.__wbindgen_malloc);
        len0 = WASM_VECTOR_LEN;
        ptr1 = passArray32ToWasm0(quad_star_ids, wasm.__wbindgen_malloc);
        len1 = WASM_VECTOR_LEN;
        ptr2 = passArrayF32ToWasm0(quad_diams, wasm.__wbindgen_malloc);
        len2 = WASM_VECTOR_LEN;
    } catch (e) {
        if (ptr2) { wasm.__wbindgen_free(ptr2, len2 * 4, 4); }
        if (ptr1) { wasm.__wbindgen_free(ptr1, len1 * 4, 4); }
        if (ptr0) { wasm.__wbindgen_free(ptr0, len0 * 4, 4); }
        throw e;
    }
    const ret = wasm.attach_verifier_data(val4, ptr0, len0, ptr1, len1, ptr2, len2);
    return ret !== 0;
}

/**
 * Returns the linear-memory pointer to the shared pre-allocated output scratch buffer.
 * Callers read `count` i32 values directly via `new Int32Array(wasmMemory.buffer, ptr, count)`.
 * @returns {number}
 */
export function get_out_ptr() {
    const ret = wasm.get_out_ptr();
    return ret >>> 0;
}

/**
 * Uploads a SKQI v1/v2 4D KD-tree once into WASM linear memory so per-quad ball queries
 * perform zero buffer copies across the JS/WASM boundary.
 * @param {number} slot
 * @param {Int32Array | number[]} tier_roots
 * @param {Uint8Array | number[]} split_dim
 * @param {Float32Array | number[]} split_val
 * @param {Int32Array | number[]} left
 * @param {Int32Array | number[]} right
 * @param {Int32Array | number[]} leaf_quad_ids
 * @param {Float32Array | number[]} quad_coords
 */
export function load_kd_tree(slot, tier_roots, split_dim, split_val, left, right, leaf_quad_ids, quad_coords) {
    const val8 = +slot;
    let ptr0, len0, ptr1, len1, ptr2, len2, ptr3, len3, ptr4, len4, ptr5, len5, ptr6, len6;
    try {
        ptr0 = passArray32ToWasm0(tier_roots, wasm.__wbindgen_malloc);
        len0 = WASM_VECTOR_LEN;
        ptr1 = passArray8ToWasm0(split_dim, wasm.__wbindgen_malloc);
        len1 = WASM_VECTOR_LEN;
        ptr2 = passArrayF32ToWasm0(split_val, wasm.__wbindgen_malloc);
        len2 = WASM_VECTOR_LEN;
        ptr3 = passArray32ToWasm0(left, wasm.__wbindgen_malloc);
        len3 = WASM_VECTOR_LEN;
        ptr4 = passArray32ToWasm0(right, wasm.__wbindgen_malloc);
        len4 = WASM_VECTOR_LEN;
        ptr5 = passArray32ToWasm0(leaf_quad_ids, wasm.__wbindgen_malloc);
        len5 = WASM_VECTOR_LEN;
        ptr6 = passArrayF32ToWasm0(quad_coords, wasm.__wbindgen_malloc);
        len6 = WASM_VECTOR_LEN;
    } catch (e) {
        if (ptr6) { wasm.__wbindgen_free(ptr6, len6 * 4, 4); }
        if (ptr5) { wasm.__wbindgen_free(ptr5, len5 * 4, 4); }
        if (ptr4) { wasm.__wbindgen_free(ptr4, len4 * 4, 4); }
        if (ptr3) { wasm.__wbindgen_free(ptr3, len3 * 4, 4); }
        if (ptr2) { wasm.__wbindgen_free(ptr2, len2 * 4, 4); }
        if (ptr1) { wasm.__wbindgen_free(ptr1, len1 * 1, 1); }
        if (ptr0) { wasm.__wbindgen_free(ptr0, len0 * 4, 4); }
        throw e;
    }
    wasm.load_kd_tree(val8, ptr0, len0, ptr1, len1, ptr2, len2, ptr3, len3, ptr4, len4, ptr5, len5, ptr6, len6);
}

/**
 * Runs the 4D KD-tree query, FOV scale bounds check, Horn 4-star quaternion fit, and
 * 4-corner reprojection gate entirely inside WASM, writing surviving quad IDs to `OUT_BUF`.
 * Returns `usize::MAX` if verifier star topology has not been attached to `slot`.
 * @param {number} slot
 * @param {number} tier_idx
 * @param {number} q0
 * @param {number} q1
 * @param {number} q2
 * @param {number} q3
 * @param {number} radius
 * @param {number} max_results
 * @param {number} img_ax
 * @param {number} img_ay
 * @param {number} img_bx
 * @param {number} img_by
 * @param {number} img_cx
 * @param {number} img_cy
 * @param {number} img_dx
 * @param {number} img_dy
 * @param {number} width
 * @param {number} height
 * @param {number} parity_i32
 * @param {number} proj_kind
 * @param {number} pass_fov_deg
 * @param {number} hint_fov_deg
 * @param {number} hint_tol_ratio
 * @param {number} tier_min_fov
 * @param {number} tier_max_fov
 * @param {number} q_err_limit
 * @returns {number}
 */
export function query_and_verify_quad_candidates_ptr(slot, tier_idx, q0, q1, q2, q3, radius, max_results, img_ax, img_ay, img_bx, img_by, img_cx, img_cy, img_dx, img_dy, width, height, parity_i32, proj_kind, pass_fov_deg, hint_fov_deg, hint_tol_ratio, tier_min_fov, tier_max_fov, q_err_limit) {
    const ret = wasm.query_and_verify_quad_candidates_ptr(slot, tier_idx, q0, q1, q2, q3, radius, max_results, img_ax, img_ay, img_bx, img_by, img_cx, img_cy, img_dx, img_dy, width, height, parity_i32, proj_kind, pass_fov_deg, hint_fov_deg, hint_tol_ratio, tier_min_fov, tier_max_fov, q_err_limit);
    return ret >>> 0;
}

/**
 * Zero-alloc 4D Euclidean ball query writing hits directly into the shared WASM scratch buffer.
 * @param {number} slot
 * @param {number} tier_idx
 * @param {number} q0
 * @param {number} q1
 * @param {number} q2
 * @param {number} q3
 * @param {number} radius
 * @param {number} max_results
 * @returns {number}
 */
export function query_loaded_kd_tree_4d_ptr(slot, tier_idx, q0, q1, q2, q3, radius, max_results) {
    const ret = wasm.query_loaded_kd_tree_4d_ptr(slot, tier_idx, q0, q1, q2, q3, radius, max_results);
    return ret >>> 0;
}

/**
 * @param {number} slot
 */
export function unload_kd_tree(slot) {
    wasm.unload_kd_tree(slot);
}
function __wbg_get_imports() {
    const import0 = {
        __proto__: null,
        __wbindgen_init_externref_table: function() {
            const table = wasm.__wbindgen_externrefs;
            table.set(0, undefined);
            table.set(1024, undefined);
            table.set(1025, null);
            table.set(1026, true);
            table.set(1027, false);
        },
    };
    return {
        __proto__: null,
        "./skyra_wasm_astrometry_bg.js": import0,
    };
}

let cachedFloat32ArrayMemory0 = null;
function getFloat32ArrayMemory0() {
    if (cachedFloat32ArrayMemory0 === null || cachedFloat32ArrayMemory0.byteLength === 0) {
        cachedFloat32ArrayMemory0 = new Float32Array(wasm.memory.buffer);
    }
    return cachedFloat32ArrayMemory0;
}

let cachedUint32ArrayMemory0 = null;
function getUint32ArrayMemory0() {
    if (cachedUint32ArrayMemory0 === null || cachedUint32ArrayMemory0.byteLength === 0) {
        cachedUint32ArrayMemory0 = new Uint32Array(wasm.memory.buffer);
    }
    return cachedUint32ArrayMemory0;
}

let cachedUint8ArrayMemory0 = null;
function getUint8ArrayMemory0() {
    if (cachedUint8ArrayMemory0 === null || cachedUint8ArrayMemory0.byteLength === 0) {
        cachedUint8ArrayMemory0 = new Uint8Array(wasm.memory.buffer);
    }
    return cachedUint8ArrayMemory0;
}

function passArray32ToWasm0(arg, malloc) {
    const ptr = malloc(arg.length * 4, 4) >>> 0;
    getUint32ArrayMemory0().set(arg, ptr / 4);
    WASM_VECTOR_LEN = arg.length;
    return ptr;
}

function passArray8ToWasm0(arg, malloc) {
    const ptr = malloc(arg.length * 1, 1) >>> 0;
    getUint8ArrayMemory0().set(arg, ptr / 1);
    WASM_VECTOR_LEN = arg.length;
    return ptr;
}

function passArrayF32ToWasm0(arg, malloc) {
    const ptr = malloc(arg.length * 4, 4) >>> 0;
    getFloat32ArrayMemory0().set(arg, ptr / 4);
    WASM_VECTOR_LEN = arg.length;
    return ptr;
}

let WASM_VECTOR_LEN = 0;

let wasmModule, wasmInstance, wasm;
function __wbg_finalize_init(instance, module) {
    wasmInstance = instance;
    wasm = instance.exports;
    wasmModule = module;
    cachedFloat32ArrayMemory0 = null;
    cachedUint32ArrayMemory0 = null;
    cachedUint8ArrayMemory0 = null;
    wasm.__wbindgen_start();
    return wasm;
}

async function __wbg_load(module, imports) {
    if (typeof Response === 'function' && module instanceof Response) {
        if (!module.ok) {
            throw new Error(`failed to fetch Wasm: ${module.status} ${module.statusText} fetching '${module.url}'`);
        }

        if (typeof WebAssembly.instantiateStreaming === 'function') {
            try {
                return await WebAssembly.instantiateStreaming(module, imports);
            } catch (e) {
                const validResponse = expectedResponseType(module.type);

                if (validResponse && module.headers.get('Content-Type') !== 'application/wasm') {
                    console.warn("`WebAssembly.instantiateStreaming` failed because your server does not serve Wasm with `application/wasm` MIME type. Falling back to `WebAssembly.instantiate` which is slower. Original error:\n", e);

                } else { throw e; }
            }
        }

        const bytes = await module.arrayBuffer();
        return await WebAssembly.instantiate(bytes, imports);
    } else {
        const instance = await WebAssembly.instantiate(module, imports);

        if (instance instanceof WebAssembly.Instance) {
            return { instance, module };
        } else {
            return instance;
        }
    }

    function expectedResponseType(type) {
        switch (type) {
            case 'basic': case 'cors': case 'default': return true;
        }
        return false;
    }
}

function initSync(module) {
    if (wasm !== undefined) return wasm;


    if (module !== undefined) {
        if (Object.getPrototypeOf(module) === Object.prototype) {
            ({module} = module)
        } else {
            console.warn('using deprecated parameters for `initSync()`; pass a single object instead')
        }
    }

    const imports = __wbg_get_imports();
    if (!(module instanceof WebAssembly.Module)) {
        module = new WebAssembly.Module(module);
    }
    const instance = new WebAssembly.Instance(module, imports);
    return __wbg_finalize_init(instance, module);
}

let __wbg_init_promise;
async function __wbg_init(module_or_path) {
    if (wasm !== undefined) return wasm;
    if (__wbg_init_promise === undefined) {
        __wbg_init_promise = __wbg_init_once(module_or_path);
        __wbg_init_promise.catch(() => { __wbg_init_promise = undefined; });
    }
    return __wbg_init_promise;
}

async function __wbg_init_once(module_or_path) {

    if (module_or_path !== undefined) {
        if (Object.getPrototypeOf(module_or_path) === Object.prototype) {
            ({module_or_path} = module_or_path)
        } else {
            console.warn('using deprecated parameters for the initialization function; pass a single object instead')
        }
    }

    if (module_or_path === undefined) {
        module_or_path = new URL('skyra_wasm_astrometry_bg.wasm', import.meta.url);
    }
    const imports = __wbg_get_imports();

    if (typeof module_or_path === 'string' || (typeof Request === 'function' && module_or_path instanceof Request) || (typeof URL === 'function' && module_or_path instanceof URL)) {
        module_or_path = fetch(module_or_path);
    }

    const { instance, module } = await __wbg_load(await module_or_path, imports);

    return __wbg_finalize_init(instance, module);
}

export { initSync, __wbg_init as default };
