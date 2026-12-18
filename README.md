# Skyra

Interactive 3D WebGL planetarium, offline deep-sky planner, solar system orrery, and mobile Android companion built with Three.js, TypeScript, React, `astronomy-engine`, `satellite.js`, and Capacitor.

- **Live Web App:** [https://skyra.pages.dev/](https://skyra.pages.dev/)
- **GitHub Pages Mirror:** [https://fts18.github.io/skyra/](https://fts18.github.io/skyra/)
- **Latest Android APK:** [GitHub Releases](https://github.com/FTS18/skyra/releases/latest)
- **CI Status:** [![Skyra CI & Android Release](https://github.com/FTS18/skyra/actions/workflows/ci-release.yml/badge.svg)](https://github.com/FTS18/skyra/actions/workflows/ci-release.yml)
- **License:** [![MIT License](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

---

## Visual Showcase

![Skyra Desktop Wide Sky with Milky Way and Constellations](.github/media/desktop-wide-sky.png)

<table>
  <tr>
    <td width="66%" align="center">
      <img src=".github/media/hips-nebula-mosaic.png" alt="Zoomed M42 Orion Nebula with CDS Alasky HiPS Imagery and 2x2 Mosaic Reticle" />
      <br />
      <sub><strong>Deep-Sky Imaging:</strong> M 42 Orion Nebula with live DSS2 HiPS tiles, 2×2 Mosaic framing reticle, and airmass telemetry</sub>
    </td>
    <td width="34%" align="center">
      <img src=".github/media/mobile-ui.png" alt="Skyra 390x844 Mobile Portrait HUD and Sky Layers Bottom Sheet" />
      <br />
      <sub><strong>Mobile HUD (390×844):</strong> Compact top pill header, touch-first dock, and swipe-to-dismiss bottom sheets</sub>
    </td>
  </tr>
</table>

---

## Key Capabilities

### Astronomy & Rendering (`@skyra/sky-engine`, `@skyra/astro-core`)
- **119,600+ HYG Stars + HEALPix LOD Streaming:** Precompiled binary star catalog (`stars_base.bin` + 648 HEALPix tiles) with stellar proper motion propagation, spectral B-V coloration, scintillation, and Bennett atmospheric refraction.
- **Solar System, Shadows & Surface Rotation:** Sun, Moon (live phase lighting, libration, Earth umbra/penumbra eclipse shader, selenographic lunar features below `2.6 deg`), real geometric Saturn ring shadows, sidereal planetary spin (`Jupiter`, `Mars`), Jupiter's Great Red Spot + live Galilean moon transit shadows, Mars polar caps, active MPC comets, and 3D Heliocentric Orrery mode.
- **Multi-Band All-Sky HiPS Surveys:** Switchable tiled sky surveys streamed over CORS from CDS Alasky (`Optical DSS2`, `Finkbeiner H-alpha`, `2MASS Near-IR`, and `Mellinger Optical`).
- **Rayleigh Twilight, Zodiacal Light & Active Meteors:** Continuous sky-to-horizon Rayleigh/Mie dawn/dusk scattering, Belt of Venus anti-twilight band, dark-sky OH airglow + zodiacal dust cone, and radiant-aligned meteor shower streaks driven by active `METEOR_SHOWERS` peak windows (`Quadrantids`, `Perseids`, `Geminids`, etc.).
- **Sky Cultures, Vedic Panchang & Horizon Modes:** Switch between `Western IAU` (88 constellations + translucent celestial silhouette artwork overlay), `Indian Nakshatras` (27/28 lunar mansions with optional `Abhijit`, Yogataras, and Hindi/Sanskrit aliases), `West + Vedic` blended view, `Chinese 28 Xiu`, and `Classical Greek` with `Alt/Az`, `RA/Dec`, and `Both + Meridian` grids. Includes live Lahiri-Ayanamsa Panchang (`Tithi`, `Paksha`, `Nakshatra`, `Rashi`, `Rahu/Ketu`, `Bhadra`, `Shani Sade Sati`) for Indian observer sites and a three-state Horizon mode (`Translucent` | `Solid` | `Sky 360°`) with sub-horizon Alt/Az grids and obsidian cardinal pills.
- **Target Sky Path, Solar Analemma & Custom Catalogs:** Plot projected sky paths (`Show Path`) for targets, inspect the 1-year noon **Solar Analemma** figure-8 curve with Solstice/Equinox labels and hover date tooltips, and import custom `CSV`/text target lists (`RA`, `Dec`, `Name`) directly onto the sky dome.
- **Live Satellite Swarm:** Worker-threaded `satellite.js` SGP4 propagation with sunlit vs. Earth-shadow orbital track coloring, 72-hour night-visible overhead pass predictions (deduplicated by station family), `ISRO` spacecraft badges, and TLE freshness indicators.
- **Refraction-Matched Target Picking:** Pixel-accurate angular picking (`14px` mouse / `24px` touch) with inverse atmospheric refraction near the horizon so taps and clicks land directly on the rendered object.

### Astrophotography, Planning & Hardware Control (`@skyra/web`, `@skyra/api`)
- **Unified 5-Tab Observatory Workspace (`Tonight | Log | Optics | Mount | Layers`):** Consolidated planning panel sharing one flat borderless layout across mobile sheets, desktop Dock popovers, and the desktop Sidebar.
- **Framing, Mosaics, Polar Alignment & SNR:** Camera sensor frames, multi-panel `2x1` / `2x2` / `3x2` mosaic planner with configurable overlap and N.I.N.A JSON export, Bortle-aware sub-exposure / gain SNR estimator, Ocular + Barlow eyepiece view, Telrad rings (`0.5° / 2° / 4°`), and live `Polaris` / `Sigma Octantis` hour-angle polar scope clock dial.
- **"What's Tonight" Guided Wizard, Darkness Timeline & Space Weather:** Bortle-aware and Moon-separation-ranked target recommendations filtered by optics (`Best | Eye | Binos | Scope`), **Astronomical Darkness & Moonless Night** timeline bar, night altitude & airmass curves (with context-aware daylight duration for the Sun), Meridian transit / flip countdown timer, Open-Meteo seeing forecast, NOAA SWPC **Space Weather** (`Kp`-index, geomagnetic scale, aurora alert, GOES X-ray class), local solar/lunar eclipse contacts with India (`IST`) visibility & penumbral semi-duration, planet-Moon conjunctions, expandable Wikipedia summaries, and IndexedDB Observation Log (`CSV` + `N.I.N.A JSON` export).
- **GOTO Telescope Bridge:** Connect physical mounts over **ASCOM Alpaca REST** or **WebSerial LX200** for live viewport mount crosshair polling, `Slew`, `Sync`, `Park/Unpark`, and `Abort`.

### Desktop & Mobile UX (`@skyra/web`, `@skyra/mobile`)
- **Switchable Desktop Workspace (`Sidebar` | `Dock`):** Toggle between a fixed right-side `Sidebar` rail (`Inspect | Tonight | Log | Optics | Mount | Layers` + inline time/location/share controls) and a compact floating `Dock` + corner `Time Pill` without touch-only `Gyro` or `AR` clutter on desktop.
- **Bilingual Search, Global Tooltips & One-Handed Mobile HUD:** Space/hyphen-tolerant and Hindi/Sanskrit-aliased search (`M31`, `Mangal`, `Dhruva`, `Saptarishi`), single global tooltip portal, compact mobile header (`Alt · Az` + 1-tap `FOV` zoom stepper, Location & Bortle 1–9 selector, Share), daytime-only `Night` sky preview, Android `FLAG_KEEP_SCREEN_ON` + Web WakeLock, sticky edge-to-edge immersive mode (`H`), hardware Volume `+/-` zoom on Android, 1-tap `Mag+Gyro Fusion` alignment (`Align Moon` / `Polaris`), and mobile PWA install prompt.

---

## Catalogs & Data Attribution

| Dataset / Service | Usage in Skyra | Source |
| :--- | :--- | :--- |
| **HYG Database v4.1** | 119,600+ stars, coordinates, B-V spectral color, distances, proper motion | [Astronexus HYG](https://github.com/astronexus/HYG-Database) |
| **OpenNGC** | Deep-sky catalog (Messier, NGC, IC, Collinder, VdB), dimensions, orientation angles | [OpenNGC](https://github.com/mattiaverga/OpenNGC) |
| **Stellarium / IAU Constellations** | 88 IAU constellation figures/boundaries + cultural asterisms | [Stellarium](https://stellarium.org/) |
| **CDS Alasky HiPS** | Progressive all-sky FITS/JPEG tiles (`DSS2`, `H-alpha`, `2MASS`, `Mellinger`) | [CDS HiPS](https://alasky.cds.unistra.fr/) |
| **`astronomy-engine`** | High-precision Solar System ephemerides, eclipses, phases, conjunctions | [astronomy-engine](https://github.com/cosinekitty/astronomy) |
| **CelesTrak & MPC** | Real-time SGP4 satellite TLEs (`satellite.js`) and active bright comet elements | [CelesTrak](https://celestrak.org/) · [MPC](https://minorplanetcenter.net/) |
| **Open-Meteo, NOAA SWPC & Wikimedia** | Cloud/wind forecasts, live `Kp`-index / GOES X-ray space weather, and target summaries | [Open-Meteo](https://open-meteo.com/) · [NOAA SWPC](https://www.swpc.noaa.gov/) · [Wikipedia REST](https://www.mediawiki.org/wiki/API:REST_API) |

---

## Monorepo Structure

```text
skyra/
├── apps/
│   ├── web/        # React + Vite + Tailwind v4 HUD (Sidebar/Dock + mobile), PWA, service worker
│   ├── api/        # Hono Node server (TLE cache, MPC comets, Wikipedia proxy, NOAA space weather, alerts)
│   └── mobile/     # Capacitor Android project & Gradle build
├── packages/
│   ├── astro-core/ # Astrometry transforms, binary catalog format, HEALPix, Panchang, darkness/path & mount math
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
| `U` | Cycle horizon ground mode (`Translucent` / `Solid` / `Sky 360°`) |
| `Y` | Toggle device gyroscope pointing *(mobile/touch only)* |
| `R` | Toggle camera AR overlay *(mobile/touch only)* |
| `I` | Toggle Constellation Artwork silhouette overlay |
| `H` | Toggle Immersive Sky mode (hide/show HUD) |
| `P` | Toggle Astro Planner drawer *(Dock mode)* |
| `N` | Toggle normal night sky preview *(available during daytime)* |
| `Shift + D` | Toggle performance & telemetry overlay |
| `Esc` | Clear active selection / close open dialogs |

---

## Contributing, Security & License

- **Contributing:** See [CONTRIBUTING.md](CONTRIBUTING.md) for development workflows, catalog compilation (`pnpm data:compile`), and PR checks.
- **Security:** Report security issues privately per [SECURITY.md](SECURITY.md).
- **License:** Released under the [MIT License](LICENSE).
