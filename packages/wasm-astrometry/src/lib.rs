use std::cell::RefCell;
use std::collections::HashMap;
use wasm_bindgen::prelude::*;

const LEAF_MARKER: u8 = 0xff;
const MAX_STACK: usize = 256;
const INITIAL_OUT_CAP: usize = 256;

struct ResidentKdTree {
    tier_roots: Vec<i32>,
    split_dim: Vec<u8>,
    split_val: Vec<f32>,
    left: Vec<i32>,
    right: Vec<i32>,
    leaf_quad_ids: Vec<i32>,
    quad_coords: Vec<f32>,
    stars_xyz: Vec<f32>,
    quad_star_ids: Vec<u32>,
    quad_diams: Vec<f32>,
}

thread_local! {
    static TREE_STORE: RefCell<HashMap<u32, ResidentKdTree>> = RefCell::new(HashMap::new());
    static OUT_BUF: RefCell<Vec<i32>> = RefCell::new(vec![0i32; INITIAL_OUT_CAP]);
}

/// Uploads a SKQI v1/v2 4D KD-tree once into WASM linear memory so per-quad ball queries
/// perform zero buffer copies across the JS/WASM boundary.
#[wasm_bindgen]
#[allow(clippy::too_many_arguments)]
pub fn load_kd_tree(
    slot: u32,
    tier_roots: &[i32],
    split_dim: &[u8],
    split_val: &[f32],
    left: &[i32],
    right: &[i32],
    leaf_quad_ids: &[i32],
    quad_coords: &[f32],
) {
    let tree = ResidentKdTree {
        tier_roots: tier_roots.to_vec(),
        split_dim: split_dim.to_vec(),
        split_val: split_val.to_vec(),
        left: left.to_vec(),
        right: right.to_vec(),
        leaf_quad_ids: leaf_quad_ids.to_vec(),
        quad_coords: quad_coords.to_vec(),
        stars_xyz: Vec::new(),
        quad_star_ids: Vec::new(),
        quad_diams: Vec::new(),
    };
    TREE_STORE.with(|store| {
        store.borrow_mut().insert(slot, tree);
    });
}

/// Attaches catalog unit vectors and quad topology to a loaded slot so candidate scale checks,
/// Horn's 4-star quaternion fit, and 4-corner reprojection run natively inside WASM.
#[wasm_bindgen]
pub fn attach_verifier_data(
    slot: u32,
    stars_xyz: &[f32],
    quad_star_ids: &[u32],
    quad_diams: &[f32],
) -> bool {
    TREE_STORE.with(|store| {
        let mut borrow = store.borrow_mut();
        let Some(tree) = borrow.get_mut(&slot) else {
            return false;
        };
        tree.stars_xyz = stars_xyz.to_vec();
        tree.quad_star_ids = quad_star_ids.to_vec();
        tree.quad_diams = quad_diams.to_vec();
        true
    })
}

#[wasm_bindgen]
pub fn unload_kd_tree(slot: u32) {
    TREE_STORE.with(|store| {
        store.borrow_mut().remove(&slot);
    });
}

/// Returns the linear-memory pointer to the shared pre-allocated output scratch buffer.
/// Callers read `count` i32 values directly via `new Int32Array(wasmMemory.buffer, ptr, count)`.
#[wasm_bindgen]
pub fn get_out_ptr() -> *const i32 {
    OUT_BUF.with(|buf| buf.borrow().as_ptr())
}

/// Zero-alloc 4D Euclidean ball query writing hits directly into the shared WASM scratch buffer.
#[wasm_bindgen]
#[allow(clippy::too_many_arguments)]
pub fn query_loaded_kd_tree_4d_ptr(
    slot: u32,
    tier_idx: usize,
    q0: f32,
    q1: f32,
    q2: f32,
    q3: f32,
    radius: f32,
    max_results: usize,
) -> usize {
    if max_results == 0 {
        return 0;
    }
    TREE_STORE.with(|store| {
        let borrow = store.borrow();
        let Some(tree) = borrow.get(&slot) else {
            return 0;
        };
        OUT_BUF.with(|out_cell| {
            let mut out = out_cell.borrow_mut();
            if out.len() < max_results {
                out.resize(max_results, 0);
            }
            query_kd_tree_internal(
                &tree.tier_roots,
                &tree.split_dim,
                &tree.split_val,
                &tree.left,
                &tree.right,
                &tree.leaf_quad_ids,
                &tree.quad_coords,
                tier_idx,
                q0,
                q1,
                q2,
                q3,
                radius,
                &mut out[..max_results],
                max_results,
            )
        })
    })
}

#[allow(clippy::too_many_arguments)]
fn query_kd_tree_internal(
    tier_roots: &[i32],
    split_dim: &[u8],
    split_val: &[f32],
    left: &[i32],
    right: &[i32],
    leaf_quad_ids: &[i32],
    quad_coords: &[f32],
    tier_idx: usize,
    q0: f32,
    q1: f32,
    q2: f32,
    q3: f32,
    radius: f32,
    out_indices: &mut [i32],
    max_results: usize,
) -> usize {
    if tier_idx >= tier_roots.len() || max_results == 0 || out_indices.is_empty() {
        return 0;
    }
    let root = tier_roots[tier_idx];
    if root < 0 {
        return 0;
    }

    let limit = max_results.min(out_indices.len()).min(256);
    let mut best_dist_sq = [0.0f32; 256];
    let mut r_sq = radius * radius;
    let mut worst_idx: usize = 0;
    let mut worst_dist_sq: f32 = -1.0;
    let mut stack = [0i32; MAX_STACK];
    let mut sp: usize = 1;
    stack[0] = root;
    let mut found: usize = 0;

    while sp > 0 {
        sp -= 1;
        let node_i32 = stack[sp];
        if node_i32 < 0 {
            continue;
        }
        let node = node_i32 as usize;
        if node >= split_dim.len()
            || node >= split_val.len()
            || node >= left.len()
            || node >= right.len()
        {
            continue;
        }

        let dim = split_dim[node];
        if dim == LEAF_MARKER {
            let start = left[node].max(0) as usize;
            let count = right[node].max(0) as usize;
            let end = start.saturating_add(count).min(leaf_quad_ids.len());
            for &q_idx_i32 in &leaf_quad_ids[start..end] {
                if q_idx_i32 < 0 {
                    continue;
                }
                let base = (q_idx_i32 as usize).saturating_mul(4);
                if base + 3 >= quad_coords.len() {
                    continue;
                }
                let d0 = q0 - quad_coords[base];
                let d1 = q1 - quad_coords[base + 1];
                let d2 = q2 - quad_coords[base + 2];
                let d3 = q3 - quad_coords[base + 3];
                let d_sq = d0 * d0 + d1 * d1 + d2 * d2 + d3 * d3;
                if d_sq > r_sq {
                    continue;
                }
                if found < limit {
                    out_indices[found] = q_idx_i32;
                    best_dist_sq[found] = d_sq;
                    if d_sq > worst_dist_sq {
                        worst_dist_sq = d_sq;
                        worst_idx = found;
                    }
                    found += 1;
                    if found == limit {
                        r_sq = worst_dist_sq;
                    }
                } else if d_sq < worst_dist_sq {
                    out_indices[worst_idx] = q_idx_i32;
                    best_dist_sq[worst_idx] = d_sq;
                    let mut next_worst = 0usize;
                    let mut next_max = best_dist_sq[0];
                    for k in 1..limit {
                        if best_dist_sq[k] > next_max {
                            next_max = best_dist_sq[k];
                            next_worst = k;
                        }
                    }
                    worst_idx = next_worst;
                    worst_dist_sq = next_max;
                    r_sq = next_max;
                }
            }
            continue;
        }

        let q_val = match dim {
            0 => q0,
            1 => q1,
            2 => q2,
            _ => q3,
        };
        let diff = q_val - split_val[node];
        let (near_child, far_child) = if diff <= 0.0 {
            (left[node], right[node])
        } else {
            (right[node], left[node])
        };

        if diff * diff <= r_sq && far_child >= 0 && sp < MAX_STACK {
            stack[sp] = far_child;
            sp += 1;
        }
        if near_child >= 0 && sp < MAX_STACK {
            stack[sp] = near_child;
            sp += 1;
        }
    }

    // Sort k-nearest closest-first so tightest 4D hash matches verify ahead of ball-edge noise.
    for i in 1..found {
        let key_d = best_dist_sq[i];
        let key_idx = out_indices[i];
        let mut j = i;
        while j > 0 && best_dist_sq[j - 1] > key_d {
            best_dist_sq[j] = best_dist_sq[j - 1];
            out_indices[j] = out_indices[j - 1];
            j -= 1;
        }
        best_dist_sq[j] = key_d;
        out_indices[j] = key_idx;
    }

    found
}

fn dot3(a: [f64; 3], b: [f64; 3]) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

fn cross3(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}

fn norm3(v: [f64; 3]) -> [f64; 3] {
    let len = (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt();
    let inv = if len > 0.0 { 1.0 / len } else { 1.0 };
    [v[0] * inv, v[1] * inv, v[2] * inv]
}

fn rot_quat(q: [f64; 4], v: [f64; 3]) -> [f64; 3] {
    let (qx, qy, qz, qw) = (q[0], q[1], q[2], q[3]);
    let ix = qw * v[0] + qy * v[2] - qz * v[1];
    let iy = qw * v[1] + qz * v[0] - qx * v[2];
    let iz = qw * v[2] + qx * v[1] - qy * v[0];
    let iw = -qx * v[0] - qy * v[1] - qz * v[2];
    [
        ix * qw + iw * -qx + iy * -qz - iz * -qy,
        iy * qw + iw * -qy + iz * -qx - ix * -qz,
        iz * qw + iw * -qz + ix * -qy - iy * -qx,
    ]
}

fn jacobi_largest_quat(mut a: [f64; 16]) -> [f64; 4] {
    let mut v = [
        1.0f64, 0.0, 0.0, 0.0,
        0.0, 1.0, 0.0, 0.0,
        0.0, 0.0, 1.0, 0.0,
        0.0, 0.0, 0.0, 1.0,
    ];
    for _ in 0..28 {
        let mut max_val = 0.0f64;
        let mut p = 0usize;
        let mut q = 1usize;
        for r in 0..4 {
            for c in (r + 1)..4 {
                let val = a[r * 4 + c].abs();
                if val > max_val {
                    max_val = val;
                    p = r;
                    q = c;
                }
            }
        }
        if max_val < 1e-13 {
            break;
        }
        let app = a[p * 4 + p];
        let aqq = a[q * 4 + q];
        let apq = a[p * 4 + q];
        let tau = (aqq - app) / (2.0 * apq);
        let t = if tau >= 0.0 {
            1.0 / (tau + (1.0 + tau * tau).sqrt())
        } else {
            -1.0 / (-tau + (1.0 + tau * tau).sqrt())
        };
        let c = 1.0 / (1.0 + t * t).sqrt();
        let s = t * c;
        a[p * 4 + p] = app - t * apq;
        a[q * 4 + q] = aqq + t * apq;
        a[p * 4 + q] = 0.0;
        a[q * 4 + p] = 0.0;
        for k in 0..4 {
            if k == p || k == q {
                continue;
            }
            let akp = a[k * 4 + p];
            let akq = a[k * 4 + q];
            let nkp = c * akp - s * akq;
            let nkq = s * akp + c * akq;
            a[k * 4 + p] = nkp;
            a[p * 4 + k] = nkp;
            a[k * 4 + q] = nkq;
            a[q * 4 + k] = nkq;
        }
        for k in 0..4 {
            let vkp = v[k * 4 + p];
            let vkq = v[k * 4 + q];
            v[k * 4 + p] = c * vkp - s * vkq;
            v[k * 4 + q] = s * vkp + c * vkq;
        }
    }
    let mut best_col = 0usize;
    let mut best_eig = a[0];
    for col in 1..4 {
        let eig = a[col * 4 + col];
        if eig > best_eig {
            best_eig = eig;
            best_col = col;
        }
    }
    let w = v[best_col];
    let x = v[4 + best_col];
    let y = v[8 + best_col];
    let z = v[12 + best_col];
    let n = (x * x + y * y + z * z + w * w).sqrt();
    let inv = if n > 0.0 { 1.0 / n } else { 1.0 };
    [x * inv, y * inv, z * inv, w * inv]
}

fn pixel_to_cam_ray(px: f64, py: f64, cx: f64, cy: f64, focal: f64, parity: f64, proj_kind: u8) -> [f64; 3] {
    let f = focal.max(10.0);
    let u = ((px - cx) * parity) / f;
    let v = (py - cy) / f;
    if proj_kind == 0 {
        return norm3([u, v, 1.0]);
    }
    let r = (u * u + v * v).sqrt();
    if r < 1e-7 {
        return [0.0, 0.0, 1.0];
    }
    let theta = match proj_kind {
        2 => 2.0 * (r * 0.5).min(1.0).asin(),
        3 => 2.0 * (r * 0.5).atan(),
        _ => r,
    };
    let sin_t = theta.sin();
    norm3([(u / r) * sin_t, (v / r) * sin_t, theta.cos()])
}

fn project_eq_px(
    eq: [f64; 3],
    center: [f64; 3],
    right: [f64; 3],
    down: [f64; 3],
    cx: f64,
    cy: f64,
    focal: f64,
    parity: f64,
    proj_kind: u8,
) -> Option<(f64, f64)> {
    let z = dot3(eq, center);
    if proj_kind != 0 {
        if z <= -0.35 {
            return None;
        }
        let u_plane = dot3(eq, right);
        let v_plane = dot3(eq, down);
        let r_tan = (u_plane * u_plane + v_plane * v_plane).sqrt();
        let theta = z.clamp(-1.0, 1.0).acos();
        let max_t = if proj_kind == 1 { 2.15 } else { 2.35 };
        if theta > max_t {
            return None;
        }
        if r_tan < 1e-7 {
            return Some((cx, cy));
        }
        let r_proj = match proj_kind {
            1 => theta,
            2 => 2.0 * (theta * 0.5).sin(),
            _ => 2.0 * (theta * 0.5).tan(),
        };
        let s = r_proj / r_tan;
        return Some((cx + u_plane * s * focal * parity, cy + v_plane * s * focal));
    }
    if z <= 0.18 {
        return None;
    }
    let u = dot3(eq, right) / z;
    let v = dot3(eq, down) / z;
    if u * u + v * v > 6.0 {
        return None;
    }
    Some((cx + u * focal * parity, cy + v * focal))
}

fn fov_deg_from_focal(height: f64, focal: f64, proj_kind: u8) -> f64 {
    let half_h = height * 0.5 / focal.max(1.0);
    let rad_to_deg = 180.0 / std::f64::consts::PI;
    match proj_kind {
        1 => 2.0 * half_h * rad_to_deg,
        2 => 4.0 * (half_h * 0.5).min(1.0).asin() * rad_to_deg,
        3 => 4.0 * (half_h * 0.5).atan() * rad_to_deg,
        _ => 2.0 * half_h.atan() * rad_to_deg,
    }
}

fn focal_from_fov_deg(height: f64, fov_deg: f64, proj_kind: u8) -> f64 {
    let rad = (fov_deg * std::f64::consts::PI / 180.0).max(0.002);
    match proj_kind {
        1 => height / rad,
        2 => height / (4.0 * (rad * 0.25).sin()).max(0.002),
        3 => height / (4.0 * (rad * 0.25).tan()).max(0.002),
        _ => height / (2.0 * (rad * 0.5).tan()).max(0.002),
    }
}

/// Runs the 4D KD-tree query, FOV scale bounds check, Horn 4-star quaternion fit, and
/// 4-corner reprojection gate entirely inside WASM, writing surviving quad IDs to `OUT_BUF`.
/// Returns `usize::MAX` if verifier star topology has not been attached to `slot`.
#[wasm_bindgen]
#[allow(clippy::too_many_arguments)]
pub fn query_and_verify_quad_candidates_ptr(
    slot: u32,
    tier_idx: usize,
    q0: f32,
    q1: f32,
    q2: f32,
    q3: f32,
    radius: f32,
    max_results: usize,
    img_ax: f64,
    img_ay: f64,
    img_bx: f64,
    img_by: f64,
    img_cx: f64,
    img_cy: f64,
    img_dx: f64,
    img_dy: f64,
    width: f64,
    height: f64,
    parity_i32: i32,
    proj_kind: u8,
    pass_fov_deg: f64,
    hint_fov_deg: f64,
    hint_tol_ratio: f64,
    tier_min_fov: f64,
    tier_max_fov: f64,
    q_err_limit: f64,
) -> usize {
    if max_results == 0 {
        return 0;
    }
    TREE_STORE.with(|store| {
        let borrow = store.borrow();
        let Some(tree) = borrow.get(&slot) else {
            return usize::MAX;
        };
        if tree.stars_xyz.is_empty() || tree.quad_star_ids.is_empty() || tree.quad_diams.is_empty() {
            return usize::MAX;
        }
        OUT_BUF.with(|out_cell| {
            let mut out = out_cell.borrow_mut();
            if out.len() < max_results {
                out.resize(max_results, 0);
            }
            let raw_count = query_kd_tree_internal(
                &tree.tier_roots,
                &tree.split_dim,
                &tree.split_val,
                &tree.left,
                &tree.right,
                &tree.leaf_quad_ids,
                &tree.quad_coords,
                tier_idx,
                q0,
                q1,
                q2,
                q3,
                radius,
                &mut out[..max_results],
                max_results,
            );
            let pix_ab = (img_ax - img_bx).hypot(img_ay - img_by);
            let parity = if parity_i32 < 0 { -1.0f64 } else { 1.0f64 };
            let cx = width * 0.5;
            let cy = height * 0.5;
            let img_pts = [(img_ax, img_ay), (img_bx, img_by), (img_cx, img_cy), (img_dx, img_dy)];
            let expected_diam = if pass_fov_deg > 0.0 {
                let f_pass = focal_from_fov_deg(height, pass_fov_deg, proj_kind);
                Some(match proj_kind {
                    1 => pix_ab / f_pass,
                    2 => 2.0 * (pix_ab / (2.0 * f_pass)).min(1.0).asin(),
                    3 => 4.0 * (pix_ab / (4.0 * f_pass)).atan(),
                    _ => 2.0 * (pix_ab / (2.0 * f_pass)).atan(),
                })
            } else {
                None
            };

            let mut kept = 0usize;
            for ci in 0..raw_count {
                let q_idx = out[ci];
                if q_idx < 0 {
                    continue;
                }
                let q_u = q_idx as usize;
                if q_u >= tree.quad_diams.len() {
                    continue;
                }
                let ang_diam = tree.quad_diams[q_u] as f64;
                if let Some(exp) = expected_diam {
                    if (ang_diam - exp).abs() > 0.05f64.max(exp * 0.42) {
                        continue;
                    }
                }
                let initial_focal = match proj_kind {
                    1 => pix_ab / ang_diam.max(0.002),
                    2 => pix_ab / (2.0 * (ang_diam * 0.5).sin()).max(0.002),
                    3 => pix_ab / (4.0 * (ang_diam * 0.25).tan()).max(0.002),
                    _ => pix_ab / (2.0 * (ang_diam * 0.5).tan()).max(0.002),
                };
                let approx_fov = fov_deg_from_focal(height, initial_focal, proj_kind);
                if approx_fov < tier_min_fov || approx_fov > tier_max_fov {
                    continue;
                }
                if hint_tol_ratio > 0.0
                    && hint_fov_deg > 0.0
                    && (approx_fov - hint_fov_deg).abs() > hint_fov_deg * hint_tol_ratio
                {
                    continue;
                }
                let q_base = q_u * 4;
                if q_base + 3 >= tree.quad_star_ids.len() {
                    continue;
                }
                let mut sky_pts = [[0.0f64; 3]; 4];
                let mut valid = true;
                for k in 0..4 {
                    let s_base = (tree.quad_star_ids[q_base + k] as usize).saturating_mul(3);
                    if s_base + 2 >= tree.stars_xyz.len() {
                        valid = false;
                        break;
                    }
                    sky_pts[k] = [
                        tree.stars_xyz[s_base] as f64,
                        tree.stars_xyz[s_base + 1] as f64,
                        tree.stars_xyz[s_base + 2] as f64,
                    ];
                }
                if !valid {
                    continue;
                }
                let (mut sxx, mut sxy, mut sxz) = (0.0f64, 0.0f64, 0.0f64);
                let (mut syx, mut syy, mut syz) = (0.0f64, 0.0f64, 0.0f64);
                let (mut szx, mut szy, mut szz) = (0.0f64, 0.0f64, 0.0f64);
                for k in 0..4 {
                    let v = pixel_to_cam_ray(img_pts[k].0, img_pts[k].1, cx, cy, initial_focal, parity, proj_kind);
                    let u = sky_pts[k];
                    sxx += u[0] * v[0]; sxy += u[0] * v[1]; sxz += u[0] * v[2];
                    syx += u[1] * v[0]; syy += u[1] * v[1]; syz += u[1] * v[2];
                    szx += u[2] * v[0]; szy += u[2] * v[1]; szz += u[2] * v[2];
                }
                let k_mat = [
                    sxx + syy + szz, szy - syz, sxz - szx, syx - sxy,
                    szy - syz, sxx - syy - szz, sxy + syx, szx + sxz,
                    sxz - szx, sxy + syx, -sxx + syy - szz, syz + szy,
                    syx - sxy, szx + sxz, syz + szy, -sxx - syy + szz,
                ];
                let q = jacobi_largest_quat(k_mat);
                let r_raw = norm3(rot_quat(q, [1.0, 0.0, 0.0]));
                let center_eq = norm3(rot_quat(q, [0.0, 0.0, 1.0]));
                let rc = dot3(r_raw, center_eq);
                let right_eq = norm3([
                    r_raw[0] - rc * center_eq[0],
                    r_raw[1] - rc * center_eq[1],
                    r_raw[2] - rc * center_eq[2],
                ]);
                let down_eq = norm3(cross3(center_eq, right_eq));

                let mut pass_all = true;
                for k in 0..4 {
                    let Some((px, py)) = project_eq_px(
                        sky_pts[k], center_eq, right_eq, down_eq, cx, cy, initial_focal, parity, proj_kind,
                    ) else {
                        pass_all = false;
                        break;
                    };
                    if (px - img_pts[k].0).hypot(py - img_pts[k].1) > q_err_limit {
                        pass_all = false;
                        break;
                    }
                }
                if pass_all {
                    out[kept] = q_idx;
                    kept += 1;
                }
            }
            kept
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resident_slot_query_matches_expected_quad() {
        let roots = [0i32];
        let split_dim = [LEAF_MARKER];
        let split_val = [0.0f32];
        let left = [0i32];
        let right = [2i32];
        let leaf_ids = [0i32, 1i32];
        let coords = [0.2f32, 0.1, 0.6, -0.1, 0.9, 0.4, 0.9, -0.3];
        load_kd_tree(7, &roots, &split_dim, &split_val, &left, &right, &leaf_ids, &coords);

        let count = query_loaded_kd_tree_4d_ptr(7, 0, 0.21, 0.09, 0.59, -0.11, 0.05, 4);
        assert_eq!(count, 1);
        OUT_BUF.with(|buf| {
            assert_eq!(buf.borrow()[0], 0);
        });
        unload_kd_tree(7);
    }

    #[test]
    fn verifier_keeps_aligned_quad_and_drops_scrambled_quad() {
        let roots = [0i32];
        let split_dim = [LEAF_MARKER];
        let split_val = [0.0f32];
        let left = [0i32];
        let right = [2i32];
        let leaf_ids = [0i32, 1i32];
        let coords = [0.2f32, 0.1, 0.6, -0.1, 0.2, 0.1, 0.6, -0.1];
        load_kd_tree(8, &roots, &split_dim, &split_val, &left, &right, &leaf_ids, &coords);

        let focal = 800.0f64;
        let (w, h) = (1000.0f64, 750.0f64);
        let pts = [(320.0, 260.0), (680.0, 290.0), (430.0, 520.0), (610.0, 170.0)];
        let mut xyz = Vec::new();
        for &(px, py) in &pts {
            let r = pixel_to_cam_ray(px, py, w * 0.5, h * 0.5, focal, 1.0, 0);
            xyz.push(r[0] as f32);
            xyz.push(r[1] as f32);
            xyz.push(r[2] as f32);
        }
        // Quad 0 matches in order [0, 1, 2, 3]; Quad 1 scrambles [0, 1, 3, 2].
        let q_ids = [0u32, 1, 2, 3, 0, 1, 3, 2];
        let dot_ab = dot3(
            pixel_to_cam_ray(pts[0].0, pts[0].1, w * 0.5, h * 0.5, focal, 1.0, 0),
            pixel_to_cam_ray(pts[1].0, pts[1].1, w * 0.5, h * 0.5, focal, 1.0, 0),
        );
        let diam = dot_ab.clamp(-1.0, 1.0).acos() as f32;
        assert!(attach_verifier_data(8, &xyz, &q_ids, &[diam, diam]));

        let kept = query_and_verify_quad_candidates_ptr(
            8, 0, 0.2, 0.1, 0.6, -0.1, 0.05, 8,
            pts[0].0, pts[0].1, pts[1].0, pts[1].1, pts[2].0, pts[2].1, pts[3].0, pts[3].1,
            w, h, 1, 0, -1.0, -1.0, -1.0, 1.0, 96.0, 8.0,
        );
        assert_eq!(kept, 1);
        OUT_BUF.with(|buf| {
            assert_eq!(buf.borrow()[0], 0);
        });
        unload_kd_tree(8);
    }
}
