# Skyra — Performance-First 3D Planetarium & Sky Engine Roadmap

**Target Platforms:** Desktop Web, Mobile Web (PWA), Android & iOS Native Apps (via Capacitor)  
**Core Stack:** `pnpm + Turborepo Monorepo` | `TypeScript + Pure Three.js (WebGL2 / WebGPU) + Custom GLSL + Web Workers (+ optional Rust/WASM) + React HUD + Capacitor + Hono/Edge API`

---

## Non-Negotiable Performance Architecture Rules

1. **Zero UI Framework in the Render Loop:** React only renders menus, search, and info sheets. The 60–120 FPS 3D canvas runs inside `packages/sky-engine` as a standalone imperative TypeScript engine (`SkyraEngine`).
2. **Zero Per-Frame Garbage Collection (GC):** Pre-allocate reusable `Vector3`, `Quaternion`, `Matrix4`, and `Float32Array` scratch buffers outside `requestAnimationFrame`.
3. **Binary-First Data Pipeline:** Never ship huge `.json` star catalogs to the browser. Pre-compile catalogs in `tools/data-pipeline` into flat `.bin` typed buffers and spatial chunks.
4. **GPU-Compressed Textures Only:** Convert Milky Way, planetary maps, and nebula sprites to **KTX2 / Basis Universal** (`.ktx2`) so VRAM usage stays minimal and upload stalls don't happen.
5. **Float64 CPU -> Camera-Relative Float32 GPU:** Prevent extreme-zoom (`FOV < 0.5°`) vertex jitter by computing precision transforms in 64-bit doubles before uploading camera-relative offsets to the GPU.
6. **Offload Heavy Math to Web Workers:** Run `astronomy-engine`, `satellite.js`, spatial star picking, and LOD tile parsing in Workers using `Transferable` `ArrayBuffer`s.

---

## Production Monorepo Structure

```text
skyra/
├── apps/
│   ├── web/                     # Production Web App + PWA (Landing/SEO + /sky 3D app + /planner)
│   │   ├── public/              # Manifest, Service Worker, static icons, CDN references
│   │   └── src/
│   │       ├── app/             # Routes & layouts
│   │       ├── features/        # Feature modules (search, time-machine, ar-mode, alerts, auth)
│   │       ├── hooks/           # Bridge hooks connecting React HUD <-> imperative SkyraEngine
│   │       └── styles/          # OKLCH/HSL design tokens, typography, red night-vision theme
│   ├── mobile/                  # Capacitor iOS & Android shells
│   │   ├── android/             # Kotlin plugins (100Hz RotationVector, CameraX AR, SQLite)
│   │   ├── ios/                 # Swift plugins (CMMotionManager, AVFoundation AR, SQLite)
│   │   └── capacitor.config.ts
│   └── api/                     # Hono API (Cloudflare Worker + D1 + dual R2, Node/Docker cloud solver)
│       ├── migrations/          # D1 SQLite migrations (gallery, auth vault, transients, community)
│       └── src/
│           ├── routes/          # /tle, /comets, /weather, /space-weather, /alerts, /solve-sources, /gallery
│           └── lib/             # D1/R2 store, worker-thread solver, streaming pack cache, JWT & WebP guards
├── packages/
│   ├── sky-engine/              # Pure imperative Three.js (WebGL2/WebGPU) engine — ZERO React dep
│   │   └── src/
│   │       ├── core/            # Render loop, GPU resource pool, pre-allocated scratch buffers
│   │       ├── camera/          # Float64 precision camera, log FOV zoom, SLERP fly-to
│   │       ├── shaders/         # Custom GLSL (stars, atmosphere, Bortle 8-9 skyglow, Milky Way, planets)
│   │       ├── labels/          # 2D canvas / MSDF text renderer + AABB overlap collision solver
│   │       ├── lod/             # HEALPix tile streaming & LRU GPU BufferGeometry cache
│   │       └── workers/         # Ephemeris, SGP4 satellite propagation, spatial cone picking
│   ├── astro-core/              # Pure shared astronomy, plate solver, photometry, blink & sensor math
│   │   └── src/
│   │       ├── astrometry/      # Quad indices, TAN-SIP/fisheye solver, autoSkyMask, WCS/blink/photometry
│   │       ├── coords/          # RA/Dec <-> Alt/Az, Local Sidereal Time, precession, Float64 transforms
│   │       ├── sensors/         # Quaternion orientation + Madgwick/Complementary gyro-compass filter
│   │       └── catalogs/        # Binary .bin schema parser & typed-array decoders
│   ├── wasm-astrometry/         # Optional Rust/WASM 4D KD-tree, quad verifier & centroid kernel
│   ├── ui/                      # Shared accessible UI primitives & design-system components
│   └── config/                  # Shared tsconfig, ESLint, Prettier, & Tailwind presets
├── tools/
│   └── data-pipeline/           # HYG/OpenNGC/Tycho-2/Gaia compilers, CF chunks, benchmark & smoke checks
├── docs/                        # Architecture, shader notes, & API documentation
├── .env.example                 # Environment variable contract (no secrets committed)
├── .gitignore
├── DECISIONS.md                 # Architectural Decision Records (ADRs)
├── README.md                    # Workspace setup, scripts, & performance budgets
└── ROADMAP.md
```

---

## Phase-Wise Build Roadmap

### Phase 0 — Monorepo Setup & Offline Binary Data Pipeline (`packages/config/`, `tools/data-pipeline/`)
**Goal:** Set up strict production tooling (`pnpm` + Turborepo) and the binary asset compiler before writing 3D code.
- [x] Configure `pnpm` + Turborepo monorepo with shared strict TypeScript, ESLint, and Prettier rules in `packages/config/`.
- [x] Ingest open catalogs: **HYG / Hipparcos / Tycho-2** stars, **IAU** constellation stick figures & boundaries, and **Messier/NGC** Deep-Sky Objects (DSOs).
- [x] Build a **Binary Catalog Compiler** in `tools/data-pipeline/` outputting:
  - `stars_base.bin` (~15k naked-eye stars up to `mag 7.0`: packed `[x, y, z, mag, bv_color, id]`).
  - **HEALPix / Spherical Quadtree LOD tiles** (`mag 7.0 -> mag 11.5+`, supporting 100k–1M+ stars streamed on zoom).
  - Compact UTF-8 string table for star/DSO names & catalog IDs.
- [ ] Convert Milky Way equirectangular panorama, Moon albedo/normal maps, and planet textures into **`.ktx2` (Basis Universal)**. *(Web uses procedural shaders / WebP currently.)*
- **Exit Metric:** Base star data + Milky Way boots in **< 300 ms** on mobile.

---

### Phase 1 — Core Math, Sky Sphere & Precision Zoom (`packages/astro-core/`, `packages/sky-engine/`)
**Goal:** Mathematically accurate sky orientation and silky camera feel across extreme zoom ranges.
- [x] Implement & unit-test astronomical coordinate transforms in `packages/astro-core/` (`UTC + Lat/Lon -> Local Sidereal Time -> RA/Dec <-> Alt/Az <-> Three.js Right-Handed Quaternion`) verified against `astronomy-engine` / JPL reference values.
- [x] Build `SkyraCamera` inside `packages/sky-engine/`:
  - Logarithmic FOV zoom (`120°` wide-angle down to `0.25°` telescope zoom).
  - `tan(FOV / 2)`-scaled drag sensitivity + smooth velocity inertia damping.
  - Camera-relative `Float64` -> `Float32` precision handling so zooming into Jupiter/Moon never jitters.
- [x] Add smooth "Fly-To" SLERP quaternion transitions when searching/selecting objects.
- **Exit Metric:** 0°–180° orientation error < 0.01°; zero jitter at `0.1°` FOV.

---

### Phase 2 — High-Intensity GPU Shaders & Visual Polish (`packages/sky-engine/src/shaders/`)
**Goal:** Stellarium-grade visuals at 60–120 FPS in minimal GPU draw calls.
- [x] **Custom Star Shader (1 Draw Call):**
  - Point/Instanced quads with Gaussian/Airy-disk HDR falloff + subtle diffraction spikes for brightest stars (`mag < 1.5`).
  - Physical B-V color-index to RGB temperature mapping (O/B blue -> G yellow -> M red).
  - Altitude-based atmospheric extinction (dimmer near horizon) & gentle scintillation (twinkling).
- [x] **Physically Inspired Atmosphere Shader:** Real-time Rayleigh/Mie sky dome transitioning smoothly across Day, Sunset/Golden Hour, Civil/Nautical/Astronomical Twilight, and Deep Night (including `subHorizonFade` below `0°`).
- [x] **Milky Way + Nebula/DSO Layer:** Procedural Milky Way + GPU-instanced DSO sprites (Andromeda, Orion Nebula, etc.) + CDS Alasky HiPS surveys (`DSS2`, `H-alpha`, `2MASS`, `Mellinger`) that fade in dynamically with zoom & light-pollution (Bortle) setting.
- [x] **3D Solar System & Horizon:** Sun glow & soft corona, real-time Sunlit Moon phase (with normal map & eclipse shader), planets + Saturn rings, orbital & analemma curves, active MPC comets, meteor showers, and 3-state Horizon ground mode (`Translucent` / `Solid` / `Sky 360°`) + cardinal markers.
- **Exit Metric:** 100k stars + atmosphere + Milky Way running at **>= 60 FPS** on mid-range phones (`< 8 ms` GPU frame time on desktop).

---

### Phase 3 — Spherical LOD Streaming, Fast Picking & Zero-Lag Labels (`packages/sky-engine/src/lod/`, `labels/`)
**Goal:** Make massive data feel effortless and clutter-free.
- [x] **Dynamic LOD Tile Streaming:** When `FOV < 25°`, Worker fetches visible HEALPix/grid chunks, uploads into an LRU GPU `BufferGeometry` pool, and evicts off-screen tiles.
- [x] **O(1) Spatial Cone Picking:** Build a spherical spatial hash in the Worker. Clicking/tapping searches only stars inside a `1.5°` cone around the tap ray (`< 0.05 ms`—never use Three.js CPU `Raycaster` on 100k points).
- [x] **Collision-Free Label Engine:** Single 2D `<canvas>` HUD overlay sorted by magnitude + fast 2D grid/AABB collision culling so labels never overlap or cause DOM layout thrashing.
- **Exit Metric:** Zero frame drops while panning/zooming with 500+ active labels.

---

### Phase 4 — Ephemeris Worker, Satellite Swarm & Time Machine (`packages/sky-engine/src/workers/`, `apps/api/`)
**Goal:** Live dynamic sky simulation backed by cached edge telemetry.
- [x] Dedicated **Simulation Worker** computing real-time Sun, Moon, planets, eclipses, and rise/set/transit times via `astronomy-engine`.
- [x] **Live Satellite & ISS Swarm:** `apps/api` caches **CelesTrak TLEs** (ISS, Hubble, Tiangong, ISRO, Starlink trains) with bundled/CDN background sync; Worker runs SGP4 propagation (`satellite.js`), transfers `Float32Array` positions, and renders live satellites + pass arcs.
- [x] **Time Machine Controls:** Pause, real-time, `60x–10000x` speed scrubber, and "Jump to Next Event" (Next ISS Pass / Eclipse / Conjunction).
- **Exit Metric:** Main thread CPU usage `< 15%` even with 10,000 active satellites updating live.

---

### Phase 5 — Gyroscope Sensor Fusion, AR Mode & Night Vision (`packages/astro-core/src/sensors/`, `apps/web/`)
**Goal:** Buttery-smooth "Point Phone at the Sky" experience.
- [x] Pure **Quaternion orientation** pipeline (eliminates Zenith Gimbal Lock when pointing straight overhead).
- [x] **Sensor Fusion Filter:** Complementary sensor fusion blending high-rate Gyroscope with Gravity + Magnetometer, handling `screen.orientation` rotation, iOS `DeviceOrientationEvent.requestPermission()`, and 1-tap `Align Moon` / `Polaris` yaw calibration.
- [x] **Camera AR Mode:** Transparent WebGL canvas (`alpha: true`) over live camera stream + camera lens calibration nudge on touch devices.
- [x] **Astronomer Red-Light Night Mode & Daytime Preview:** Day/night sky controls preserving dark-adapted eyes and clean daytime inspection.
- **Exit Metric:** Smooth panning without compass jitter when pointing vertically (`85°–90°` altitude).

---

### Phase 6 — Production Web (`apps/web/`) + Native Mobile App (`apps/mobile/`)
**Goal:** Ship across Desktop Browser, Mobile PWA, and Google Play / Apple App Store from one core.
- [x] **Production Web (`apps/web`):** Switchable Desktop `Sidebar` / `Dock` HUD + Mobile sheet HUD, PWA + Service Worker/IndexedDB offline catalog caching, keyboard shortcuts, and deep-link URLs (`?lat=...&time=...&target=Saturn`).
- [x] **Capacitor Mobile Apps (`apps/mobile`):**
  - Custom native **Kotlin / Swift** sensor plugin (`SkyraSensorPlugin`) reading hardware-fused `TYPE_ROTATION_VECTOR` / `CMMotionManager` at `100Hz+`, plus Android `WorkManager` background ephemeris sync and volume-key zoom.
  - [ ] Native **CameraX / AVFoundation** AR preview layer (lower latency & exact focal-length/FOV metadata).
  - [ ] Offline **SQLite** catalog & local native pass-alert scheduling.
- **Exit Metric:** Fully functional offline planetarium app on Android (`skyra-android.apk`).

---

### Phase 7 — Startup Differentiators, Backend & Performance Audit (`apps/api/`, `apps/web/`)
**Goal:** Turn the engine into a complete observatory workbench and verify every bottleneck.
- [x] **Astrophotography Planner & Sky Cultures:** Framing & Mosaic reticle, sub-exposure Bortle SNR estimator, Bortle 1–9 light-pollution control (including Bortle 8–9 urban LED/sodium Mie domes & extinction), Astronomical Darkness & Moonless Night timeline, Open-Meteo cloud forecast, NOAA SWPC space weather (`/api/space-weather`), custom CSV catalogs, Vedic Panchang & Nakshatras, and ASCOM Alpaca / WebSerial LX200 mount control.
- [x] **Offline/Cloud Plate Solver (`0.14°–80°`) & Rust/WASM Kernel:** Hybrid online-first `~20 KB` source-list cloud solver (`POST /api/solve-sources` on Azure Container Apps with `worker_threads`) + offline Web Worker solver, multi-pass HEALPix-uniformized `wide`/`mid`/`deep` + `Tycho-2` / `Gaia DR3` CDN packs (`<= 16 MiB` chunks), TAN-SIP/fisheye distortion, EXIF/FITS parsing, dark-silhouette/urban foreground masking, photometric `Vmag ± err` calibration with VSX/SIMBAD/MPC lookups, batch auto-tagger, and WCS/FITS/SVG/JSON exports.
- [x] **Skyra Gallery, Cloud Vault, 3D Live Atlas & 2-Epoch Blink:** Opt-in EXIF/ICCP/XMP-stripped WebP publishing backed by HMAC `publishTicket`, Cloudflare D1 + dual-bucket R2 storage, Firebase Auth Private/Unlisted/Public Vault, `?plate=` permalinks, 3D dome Live Atlas footprints, Nearby Overlapping Plates, author filtering, likes, 3-report auto-hide + `X-Moderator-Key` moderation queue, and WCS pixel-reprojected visual flicker & crosshair blink.
- [x] **Automated Multi-Cloud CI/CD & Verification:** GitHub Actions Rust caching + `cargo test`, synthetic golden plate-solver benchmark gate, 25 MiB chunk guard, shared `ephemeris-data-branch` concurrency lock, Cloudflare D1/Worker/Pages deploy hooks, Azure Container Apps passwordless OIDC rollout, and weekly live smoke checks (`live-smoke.yml`).
- [ ] **Push Pass Alerts:** Background Web Push VAPID / FCM notifications for bright ISS flyovers and meteor shower peaks (currently uses `/api/alerts/subscribe` pass-window matching).
- [ ] **Automated Image Classifier (`nsfw_score`):** Async image moderation worker queue/cron once public Gallery submission volume grows (moderation queue UI/API + `nsfw_score` column already live).
- [ ] **Profiling Pass:** Audit in Chrome DevTools Performance, Memory Heap Snapshot (zero leaks), and Spector.js (minimize draw calls & shader switches).
  - **Final Targets:** Cold start `< 1.2s`, Frame time `< 8ms`, JS Heap `< 120MB`.
