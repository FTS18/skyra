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

## ADR-005: Switchable Desktop HUD Modes (`Sidebar` vs `Dock`) Over Shared Planner Content
- **Decision:** Keep a single `PlannerWorkspaceContent` module rendered inside both the floating `AstroPlannerPanel` (`Dock` mode / mobile sheet) and the fixed right `DesktopSidebar` (`Sidebar` mode), while omitting touch-only `Gyro` and `Camera AR` controls on desktop.
- **Why:** Avoids duplicated planning UI and dead sensor buttons on desktop while letting desktop users choose between unobstructed full-bleed canvas (`Dock`) and an always-visible observatory inspector (`Sidebar`).

## ADR-006: Three-State Horizon Ground Mode (`translucent` | `solid` | `off`) & Sub-Horizon Fade
- **Decision:** Render terrain below `0°` altitude in three switchable modes (`translucent` dimmed horizon, `solid` silhouette, and `off` 360° sky), paired with `subHorizonFade` in `ATMOSPHERE_FRAGMENT_SHADER` and obsidian-pill cardinal markers + sub-horizon Alt/Az grid lines.
- **Why:** Clamping `max(alt, 0.0)` previously washed sub-horizon space in bright horizon haze; fading scattering below `0°` keeps below-horizon targets legible when inspecting or tracking.

## ADR-007: Immediate Local Ephemeris Seeding & Honest Offline States
- **Decision:** Seed TLE and comet catalogs from localStorage or bundled `./data/tle_live.json` / `./data/comets_live.json` immediately before background network sync, surface TLE staleness age in the UI, and display explicit unavailable states with retry for weather/space-weather/pass alerts offline.
- **Why:** Prevents multi-second startup stalls on offline/firewalled networks and avoids misleading users with silent placeholder forecasts or active-looking offline alert toggles.

## ADR-008: Hybrid Edge Chunked Catalogs & `~20 KB` Source-List Cloud Solver
- **Decision:** Keep pixel decoding, auto foreground masking, star extraction, and `Wide`/`Mid`/`Deep` (`3°–80°`) solving local in Web Workers on Cloudflare Pages (`<= 16 MiB` binary chunks respecting Pages' 25 MiB cap), and add `POST /api/solve-sources` (`apps/api`) backed by Rust/WASM + LRU-cached `Tycho-2`/`Gaia DR3` packs (`apps/api/Dockerfile`, `render.yaml`) for `~20 KB` `(x, y, flux)` fallback solving.
- **Why:** Raw photos never leave the user's device and mobile browsers solve `< 2°` telescope fields with `0 MB` pack downloads and `< 20 KB` API responses, fitting comfortably within Azure Container Apps / Student VMs and `512 MB` Render Free containers.

## ADR-009: Online-First Source Extraction & Streaming Pack Cache
- **Decision:** Default plate solving to `extractOnly` in the browser worker + online `POST /api/solve-sources` with automatic offline fallback; on the cloud host, stream remote chunked packs directly to disk with SHA-256 verification, read via zero-copy `Buffer.allocUnsafeSlow`, evict heavy LRU packs before loading the next, and probe resident small packs (`wide`, `mid`, `deep`, `tycho_20`) first.
- **Why:** Eliminates multi-hundred-MB mobile downloads for `< 2°` solves, prevents Azure container OOM (`502`) spikes under heavy Gaia DR3 loads, and keeps photo pixels strictly client-side.

## ADR-010: Dual-Bucket R2 Gallery Storage, Clean WebP Stripping & Firebase Auth Vault
- **Decision:** Store public plate images in `skyra-gallery-public` (served via direct `r2.dev` URLs) and private/unlisted images in `skyra-gallery-private` (gated behind Firebase RS256 ID tokens or share tokens on the Worker), migrating objects across buckets on visibility changes, auto-hide, or delete. Strip EXIF/XMP/ICCP chunks client-side and verify clean WebP payloads server-side while allowing benign ICCP color profiles.
- **Why:** Serving high-volume public image binaries through `*.workers.dev` risks Cloudflare Section 2.8 media restrictions, while dual-bucket isolation ensures private/unlisted frames never leak via public URLs.

## ADR-011: 3D Live Atlas, 2-Epoch WCS Visual Flicker & Photometric Calibration
- **Decision:** Persist optional calibrated `unmatchedTransients` (with median-zeropoint `estimatedMag ± err`) in D1 (`0003_plate_transients.sql`), query overlapping plates via FOV-aware cone matching (`queryByCone`) and chunked HEALPix bindings (`<= 80` per D1 query), project community plate footprints on the 3D sky dome, and align any two frames into Frame A's pixel projection for `Flicker` / `Show A` / `Show B` / `Diff |A-B|` blink inspection.
- **Why:** Works around D1's 100-variable bind limit for wide-FOV cones, enables true 2-epoch transient comparison even on older plates without stored transient tables, and gives observers direct magnitude estimates plus VSX/SIMBAD/MPC lookups.

## ADR-012: Worker-Thread Cloud Solver Isolation & Automated Multi-Cloud CI/CD
- **Decision:** Isolate `CloudPlateSolver` onto Node `worker_threads` (`ThreadedCloudPlateSolver`) so long blind misses never block `/health`. Automate D1 migrations + Worker deploys via Cloudflare API token (`CLOUDFLARE_DEPLOY_ENABLED`), Azure Container Apps SHA-pinned rollouts via passwordless GitHub OIDC (`azure/login@v2`), `cargo test` + Rust caching, synthetic `goldenBenchmark.ts` regression gating, shared `ephemeris-data-branch` concurrency locking, and scheduled live smoke checks (`smokeCheckLive.ts`).
- **Why:** Keeps scale-to-zero container probes healthy, eliminates manual drift between GHCR/Azure/Worker/Pages/APK builds, and prevents race overwrites on the `ephemeris-data` orphan branch.
