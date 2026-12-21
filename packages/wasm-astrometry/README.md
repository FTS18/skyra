# skyra-wasm-astrometry

Optional Rust -> WebAssembly kernel matching Skyra's `SKQI` v1 and compact octahedral v2 4D KD-tree layouts (`query_kd_tree_4d_radius`), multi-pass quad candidate verification, and windowed sub-pixel centroid refinement (`refine_windowed_centroid`).

Used in both browser Web Workers (offline fallback) and Node `worker_threads` inside the Azure cloud solver (`apps/api/src/lib/cloudSolverWorker.ts`).

## Test & Build

Requires `wasm32-unknown-unknown` (~150 MB free disk space) and `wasm-pack`:

```bash
cargo test
rustup target add wasm32-unknown-unknown
wasm-pack build packages/wasm-astrometry --target web --release --out-dir pkg
```

At runtime, Skyra automatically falls back to the pure TypeScript typed-array kernel in `@skyra/astro-core` whenever no compiled `.wasm` artifact is present.
