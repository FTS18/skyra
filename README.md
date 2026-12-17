# Skyra

Interactive 3D WebGL planetarium, offline deep-sky planner, solar system orrery, and mobile Android companion built with Three.js, TypeScript, React, `astronomy-engine`, `satellite.js`, and Capacitor.

- **Live Web App:** [https://skyra.pages.dev/](https://skyra.pages.dev/)
- **GitHub Pages Mirror:** [https://fts18.github.io/skyra/](https://fts18.github.io/skyra/)
- **Latest Android APK:** [GitHub Releases](https://github.com/FTS18/skyra/releases/latest)
- **CI Status:** [![Skyra CI & Android Release](https://github.com/FTS18/skyra/actions/workflows/ci-release.yml/badge.svg)](https://github.com/FTS18/skyra/actions/workflows/ci-release.yml)

---

## Key Capabilities

### Astronomy & Rendering (`@skyra/sky-engine`, `@skyra/astro-core`)
- **119,600+ HYG Stars + HEALPix LOD Streaming:** Precompiled binary star catalog (`stars_base.bin` + 648 HEALPix tiles) with stellar proper motion propagation, spectral B-V coloration, scintillation, and Bennett atmospheric refraction.
- **Solar System & Deep Zoom Surface Detail:** Sun, Moon (live phase lighting, libration orientation, Earth umbra/penumbra eclipse shader, and selenographic crater/mare labels below `2.6 deg` FOV), planets through Neptune, Saturn's Cassini ring, live Galilean moons (`Io`, `Europa`, `Ganymede`, `Callisto`), meteor shower radiants, and live MPC comets.
- **3D Heliocentric Orrery View:** Interactive 3D outer-space Solar System view (`HelioVector`) with elliptical orbits, Moon around Earth, and comet trajectories.
- **Multi-Band All-Sky HiPS Surveys:** Switchable tiled sky surveys streamed over CORS from CDS Alasky (`Optical DSS2`, `Finkbeiner H-alpha`, `2MASS Near-IR`, and `Mellinger Optical`).
- **Sky Cultures & Coordinate Grids:** Switch between `Western IAU` (88 constellations + boundaries), `Indian Nakshatras` (27 lunar mansions), `Chinese 28 Xiu`, and `Classical Greek`, overlaid with `Alt/Az`, `RA/Dec Equatorial`, and `Meridian` arcs.
- **Live Satellite Swarm:** Worker-threaded `satellite.js` SGP4 propagation with sunlit vs. Earth-shadow orbital track coloring and 72-hour overhead pass / flare predictions.

### Astrophotography & Hardware Control (`@skyra/web`)
- **Framing, Mosaics & Polar Alignment:** Camera sensor frames, multi-panel `2x1` / `2x2` / `3x2` mosaic planner with configurable overlap and N.I.N.A JSON export, Ocular + Barlow eyepiece view, Telrad rings (`0.5° / 2° / 4°`), and live `Polaris` / `Sigma Octantis` hour-angle polar scope clock dial.
- **Observing Planner:** Night altitude & airmass curves, Meridian transit / flip countdown timer, Moon angular separation calculator, Open-Meteo seeing forecast, local solar eclipse contacts (`C1 / Max / C4`), planet-Moon conjunctions, and IndexedDB Observation Log (`CSV` + `N.I.N.A JSON` export).
- **GOTO Telescope Bridge:** Connect physical mounts over **ASCOM Alpaca REST** or **WebSerial LX200** for live viewport mount crosshair polling, `Slew`, `Sync`, `Park/Unpark`, and `Abort`.

---

## Monorepo Structure

```
skyra/
├── apps/
│   ├── web/        # React + Vite + Tailwind v4 HUD, PWA, service worker
│   ├── api/        # Hono Node server (TLE cache, MPC comets, Wikipedia proxy, pass alerts)
│   └── mobile/     # Capacitor Android project & Gradle build
├── packages/
│   ├── astro-core/ # Astrometry transforms, binary catalog format, HEALPix, mount & event math
│   ├── sky-engine/ # Three.js WebGL layers, GLSL shaders, Web Workers, 2D canvas HUD labels
│   └── ui/         # Shared accessible UI primitives
└── tools/
    └── data-pipeline/ # HYG, OpenNGC, and constellation binary compilers
```

---

## Local Development

Requirements: Node `>=22`, `pnpm >=10`.

```bash
pnpm install
pnpm dev
```

Verification suite:

```bash
pnpm test
pnpm typecheck
pnpm lint
pnpm build
```

Android APK build (requires Java 21 + Android SDK):

```bash
pnpm --filter @skyra/web build
pnpm --filter @skyra/mobile sync:android
cd apps/mobile/android && ./gradlew assembleDebug
```

Signed release builds in CI are configured via GitHub repository secrets: `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, and `ANDROID_KEY_PASSWORD`.

---

## Keyboard Shortcuts

| Key | Action |
| :--- | :--- |
| `/` | Focus sky object search |
| `L` | Toggle object & star labels |
| `C` | Toggle constellation lines |
| `G` | Toggle coordinate grid |
| `A` | Toggle atmospheric scattering & glow |
| `S` | Toggle live satellites |
| `Y` | Toggle device gyroscope pointing |
| `R` | Toggle camera AR overlay |
| `N` | Toggle red night-vision mode |
| `Esc` | Clear active selection |
