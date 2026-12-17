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
│   └── api/                     # Edge/Backend API (Hono / Cloudflare Workers or Fastify)
│       └── src/
│           ├── routes/          # /tle (CelesTrak cache), /weather (cloud cover), /alerts, /spots
│           ├── jobs/            # Cron jobs for TLE refresh & ISS/eclipse pass notifications
│           └── lib/             # Rate limiting, Zod validation, Redis/KV caching
├── packages/
│   ├── sky-engine/              # Pure imperative Three.js (WebGL2/WebGPU) engine — ZERO React dep
│   │   └── src/
│   │       ├── core/            # Render loop, GPU resource pool, pre-allocated scratch buffers
│   │       ├── camera/          # Float64 precision camera, log FOV zoom, SLERP fly-to
│   │       ├── shaders/         # Custom GLSL (stars, atmosphere, Milky Way, twinkling, planets)
│   │       ├── labels/          # 2D canvas / MSDF text renderer + AABB overlap collision solver
│   │       ├── lod/             # HEALPix tile streaming & LRU GPU BufferGeometry cache
│   │       └── workers/         # Ephemeris, SGP4 satellite propagation, spatial cone picking
│   ├── astro-core/              # Pure shared astronomy & sensor math (unit-tested against JPL)
│   │   └── src/
│   │       ├── coords/          # RA/Dec <-> Alt/Az, Local Sidereal Time, precession, Float64 transforms
│   │       ├── sensors/         # Quaternion orientation + Madgwick/Complementary gyro-compass filter
│   │       └── catalogs/        # Binary .bin schema parser & typed-array decoders
│   ├── ui/                      # Shared accessible UI primitives & design-system components
│   └── config/                  # Shared tsconfig, ESLint, Prettier, & Tailwind presets
├── tools/
│   └── data-pipeline/           # Offline CLI compiler: HYG/Hipparcos/Gaia -> .bin + HEALPix + .ktx2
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
- [ ] Configure `pnpm` + Turborepo monorepo with shared strict TypeScript, ESLint, and Prettier rules in `packages/config/`.
- [ ] Ingest open catalogs: **HYG / Hipparcos / Tycho-2** stars, **IAU** constellation stick figures & boundaries, and **Messier/NGC** Deep-Sky Objects (DSOs).
- [ ] Build a **Binary Catalog Compiler** in `tools/data-pipeline/` outputting:
  - `stars_base.bin` (~15k naked-eye stars up to `mag 7.0`: packed `[x, y, z, mag, bv_color, id]`).
  - **HEALPix / Spherical Quadtree LOD tiles** (`mag 7.0 -> mag 11.5+`, supporting 100k–1M+ stars streamed on zoom).
  - Compact UTF-8 string table for star/DSO names & catalog IDs.
- [ ] Convert Milky Way equirectangular panorama, Moon albedo/normal maps, and planet textures into **`.ktx2` (Basis Universal)**.
- **Exit Metric:** Base star data + Milky Way boots in **< 300 ms** on mobile.

---

### Phase 1 — Core Math, Sky Sphere & Precision Zoom (`packages/astro-core/`, `packages/sky-engine/`)
**Goal:** Mathematically accurate sky orientation and silky camera feel across extreme zoom ranges.
- [ ] Implement & unit-test astronomical coordinate transforms in `packages/astro-core/` (`UTC + Lat/Lon -> Local Sidereal Time -> RA/Dec <-> Alt/Az <-> Three.js Right-Handed Quaternion`) verified against `astronomy-engine` / JPL reference values.
- [ ] Build `SkyraCamera` inside `packages/sky-engine/`:
  - Logarithmic FOV zoom (`110°` wide-angle down to `0.05°` telescope zoom).
  - `tan(FOV / 2)`-scaled drag sensitivity + smooth velocity inertia damping.
  - Camera-relative `Float64` -> `Float32` precision handling so zooming into Jupiter/Moon never jitters.
- [ ] Add smooth "Fly-To" SLERP quaternion transitions when searching/selecting objects.
- **Exit Metric:** 0°–180° orientation error < 0.01°; zero jitter at `0.1°` FOV.

---

### Phase 2 — High-Intensity GPU Shaders & Visual Polish (`packages/sky-engine/src/shaders/`)
**Goal:** Stellarium-grade visuals at 60–120 FPS in minimal GPU draw calls.
- [ ] **Custom Star Shader (1 Draw Call):**
  - Point/Instanced quads with Gaussian/Airy-disk HDR falloff + subtle diffraction spikes for brightest stars (`mag < 1.5`).
  - Physical B-V color-index to RGB temperature mapping (O/B blue -> G yellow -> M red).
  - Altitude-based atmospheric extinction (dimmer near horizon) & gentle scintillation (twinkling).
- [ ] **Physically Inspired Atmosphere Shader:** Real-time Rayleigh/Mie sky dome transitioning smoothly across Day, Sunset/Golden Hour, Civil/Nautical/Astronomical Twilight, and Deep Night.
- [ ] **Milky Way + Nebula/DSO Layer:** Dual-layer KTX2 Milky Way + GPU-instanced DSO sprites (Andromeda, Orion Nebula, etc.) that fade in dynamically with zoom & light-pollution (Bortle) setting.
- [ ] **3D Solar System & Horizon:** Sun glow, real-time Sunlit Moon phase (with normal map craters), planets + Saturn rings, subtle orbital trails, and customizable horizon silhouette + cardinal markers.
- **Exit Metric:** 100k stars + atmosphere + Milky Way running at **>= 60 FPS** on mid-range phones (`< 8 ms` GPU frame time on desktop).

---

### Phase 3 — Spherical LOD Streaming, Fast Picking & Zero-Lag Labels (`packages/sky-engine/src/lod/`, `labels/`)
**Goal:** Make massive data feel effortless and clutter-free.
- [ ] **Dynamic LOD Tile Streaming:** When `FOV < 25°`, Worker fetches visible HEALPix/grid chunks, uploads into an LRU GPU `BufferGeometry` pool, and evicts off-screen tiles.
- [ ] **O(1) Spatial Cone Picking:** Build a spherical spatial hash in the Worker. Clicking/tapping searches only stars inside a `1.5°` cone around the tap ray (`< 0.05 ms`—never use Three.js CPU `Raycaster` on 100k points).
- [ ] **Collision-Free Label Engine:** Single 2D `<canvas>` HUD overlay (or GPU MSDF text) sorted by magnitude + fast 2D grid/AABB collision culling so labels never overlap or cause DOM layout thrashing.
- **Exit Metric:** Zero frame drops while panning/zooming with 500+ active labels.

---

### Phase 4 — Ephemeris Worker, Satellite Swarm & Time Machine (`packages/sky-engine/src/workers/`, `apps/api/`)
**Goal:** Live dynamic sky simulation backed by cached edge telemetry.
- [ ] Dedicated **Simulation Worker** computing real-time Sun, Moon, planets, eclipses, and rise/set/transit times via `astronomy-engine`.
- [ ] **Live Satellite & ISS Swarm:** `apps/api` caches **CelesTrak TLEs** (ISS, Hubble, Tiangong, Starlink trains); Worker runs SGP4 propagation (`satellite.js`), transfers `Float32Array` positions, and renders 5,000–15,000 satellites + pass arcs in 1 instanced draw call.
- [ ] **Time Machine Controls:** Pause, real-time, `10x–10000x` speed scrubber, and "Jump to Next Event" (Next ISS Pass / Eclipse / Conjunction).
- **Exit Metric:** Main thread CPU usage `< 15%` even with 10,000 active satellites updating live.

---

### Phase 5 — Gyroscope Sensor Fusion, AR Mode & Night Vision (`packages/astro-core/src/sensors/`, `apps/web/`)
**Goal:** Buttery-smooth "Point Phone at the Sky" experience.
- [ ] Pure **Quaternion orientation** pipeline (eliminates Zenith Gimbal Lock when pointing straight overhead).
- [ ] **Sensor Fusion Filter:** Implement a Complementary / Madgwick filter blending high-rate Gyroscope with Gravity + Magnetometer, handling `screen.orientation` rotation and iOS `DeviceOrientationEvent.requestPermission()`.
- [ ] **Camera AR Mode:** Transparent WebGL canvas (`alpha: true`) over live camera stream + camera lens **FOV auto-matching** + 2-finger manual Azimuth/Altitude fine-calibration nudge.
- [ ] **Astronomer Red-Light Night Mode:** Global shader/CSS color matrix preserving dark-adapted eyes outdoors.
- **Exit Metric:** Smooth panning without compass jitter when pointing vertically (`85°–90°` altitude).

---

### Phase 6 — Production Web (`apps/web/`) + Native Mobile App (`apps/mobile/`)
**Goal:** Ship across Desktop Browser, Mobile PWA, and Google Play / Apple App Store from one core.
- [ ] **Production Web (`apps/web`):** Landing & SEO pages (`/`), interactive sky viewer (`/sky`), PWA + OPFS/IndexedDB offline catalog caching, keyboard shortcuts, and deep-link URLs (`?lat=...&time=...&target=Saturn`).
- [ ] **Capacitor Mobile Apps (`apps/mobile`):**
  - Custom native **Kotlin / Swift** sensor plugin reading hardware-fused `TYPE_ROTATION_VECTOR` / `CMMotionManager` at `100Hz+`.
  - Native **CameraX / AVFoundation** AR preview layer (lower latency & exact focal-length/FOV metadata).
  - Offline **SQLite** catalog & pass-alert notifications.
- **Exit Metric:** Fully functional offline planetarium app on both Android & iOS.

---

### Phase 7 — Startup Differentiators, Backend & Performance Audit (`apps/api/`, `apps/web/`)
**Goal:** Turn the engine into a monetizable product and verify every bottleneck.
- [ ] **Astrophotography Planner:** Framing reticle (simulate Camera Sensor + Lens focal length on DSOs), Bortle light-pollution map layer, Moon interference timeline, and clear-sky weather forecast integration via `apps/api`.
- [ ] **Push Pass Alerts:** Scheduled notifications for bright ISS flyovers, eclipses, and meteor shower peaks.
- [ ] **Profiling Pass:** Audit in Chrome DevTools Performance, Memory Heap Snapshot (zero leaks), and Spector.js (minimize draw calls & shader switches).
  - **Final Targets:** Cold start `< 1.2s`, Frame time `< 8ms`, JS Heap `< 120MB`.
