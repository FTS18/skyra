# Architectural Decision Records (ADRs)

## ADR-001: Monorepo Package Separation (`sky-engine` Isolated from React UI)
- **Decision:** Keep the 3D WebGL2/WebGPU engine in `packages/sky-engine` with zero React/DOM framework dependencies; connect `apps/web` HUD only through lightweight bridge hooks and typed buffers.
- **Why:** Prevents React reconciliation and GC pressure from ever causing frame drops during 60–120 FPS sky panning and sensor updates.

## ADR-002: Pre-Compiled Binary Catalogs (`.bin`) + KTX2 Textures
- **Decision:** Reject runtime JSON parsing for star catalogs and raw PNG/JPG sky textures. Compile catalogs offline in `tools/data-pipeline` into flat `Float32Array` binary chunks + spatial LOD tiles, and compress textures to `.ktx2` (Basis Universal).
- **Why:** Cuts startup parsing from seconds to milliseconds and slashes mobile GPU VRAM usage.

## ADR-003: Pure Quaternion Sensor Pipeline + Native Capacitor Bridge
- **Decision:** Represent all sky/camera orientation exclusively with unit Quaternions (never Euler angles) and bridge native 100Hz fused sensors (`TYPE_ROTATION_VECTOR` / `CMMotionManager`) via `apps/mobile`.
- **Why:** Eliminates Zenith Gimbal Lock when pointing directly overhead and fixes mobile browser magnetometer jitter.

## ADR-004: Float64 CPU Transforms -> Camera-Relative Float32 GPU
- **Decision:** Maintain planetary/star world positions in 64-bit doubles on CPU/Workers and upload camera-relative 32-bit offsets to shaders.
- **Why:** Eliminates vertex shaking/snapping at deep telescope zoom (`FOV < 0.5°`).
