# skyra-wasm-astrometry

Optional Rust -> WebAssembly kernel matching Skyra's `SKQI` v1 4D KD-tree layout (`query_kd_tree_4d_radius`) and windowed sub-pixel centroid refinement (`refine_windowed_centroid`).

## Build

Requires `wasm32-unknown-unknown` (~150 MB free disk space) and `wasm-pack`:

```bash
rustup target add wasm32-unknown-unknown
wasm-pack build packages/wasm-astrometry --target web --release --out-dir pkg
```

At runtime, Skyra automatically falls back to the pure TypeScript typed-array kernel in `@skyra/astro-core` whenever no compiled `.wasm` artifact is present.
