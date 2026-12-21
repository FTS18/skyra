# Skyra

Interactive 3D WebGL planetarium, offline/cloud astrometric plate solver, community sky atlas, deep-sky planner, and Android companion built with Three.js, TypeScript, React, Rust/WASM, `astronomy-engine`, `satellite.js`, Hono, Cloudflare (Pages/Workers/D1/R2), Azure Container Apps, and Capacitor.

- **Live Web App:** [https://skyra.pages.dev/](https://skyra.pages.dev/)
- **Star Pack CDN:** [https://skyra-packs.pages.dev/manifest.json](https://skyra-packs.pages.dev/manifest.json)
- **GitHub Pages Mirror:** [https://fts18.github.io/skyra/](https://fts18.github.io/skyra/)
- **Latest Android APK:** [Download skyra-android.apk](https://github.com/FTS18/skyra/releases/latest/download/skyra-android.apk)
- **CI Status:** [![Skyra CI & Android Release](https://github.com/FTS18/skyra/actions/workflows/ci-release.yml/badge.svg)](https://github.com/FTS18/skyra/actions/workflows/ci-release.yml)
- **API Status:** [![Deploy Skyra API Container](https://github.com/FTS18/skyra/actions/workflows/deploy-api.yml/badge.svg)](https://github.com/FTS18/skyra/actions/workflows/deploy-api.yml)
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
- **Solar System, Shadows & Surface Rotation:** Sun, Moon (live phase lighting, libration, Earth umbra/penumbra eclipse shader, selenographic lunar features below `2.6°`), real geometric Saturn ring shadows, sidereal planetary spin (`Jupiter`, `Mars`), Jupiter's Great Red Spot + live Galilean moon transit shadows, Mars polar caps, active MPC comets, and 3D Heliocentric Orrery mode.
- **Multi-Band All-Sky HiPS Surveys & Expanded DSOs:** 3,038 OpenNGC deep-sky objects (`V <= 12.8`) plus switchable tiled sky surveys streamed over CORS from CDS Alasky (`Optical DSS2`, `Finkbeiner H-alpha`, `2MASS Near-IR`, and `Mellinger Optical`).
- **Rayleigh Twilight, Bortle 8–9 Urban Skyglow & Active Meteors:** Continuous sky-to-horizon Rayleigh/Mie scattering with LED-slate/sodium light-pollution domes, low-altitude extinction, bright-star smog halos, horizon constellation fade, Belt of Venus anti-twilight band, dark-sky OH airglow + zodiacal dust cone, and active `METEOR_SHOWERS` radiant streaks.
- **Sky Cultures, Vedic Panchang & Horizon Modes:** Switch between `Western IAU` (88 constellations + translucent celestial silhouette artwork overlay), `Indian Nakshatras` (27/28 lunar mansions with optional `Abhijit`, Yogataras, and Hindi/Sanskrit aliases), `West + Vedic` blended view, `Chinese 28 Xiu`, and `Classical Greek` with `Alt/Az`, `RA/Dec`, and `Both + Meridian` grids. Includes live Lahiri-Ayanamsa Panchang (`Tithi`, `Paksha`, `Nakshatra`, `Rashi`, `Rahu/Ketu`, `Bhadra`, `Shani Sade Sati`) and three-state Horizon mode (`Translucent` | `Solid` | `Sky 360°`).
- **Target Sky Path, Solar Analemma, Angular Ruler & Custom Catalogs:** Plot projected sky paths (`Show Path`), inspect the 1-year noon **Solar Analemma** curve, measure on-sky separations with the `M`-key angular distance ruler, and import custom `CSV`/text target lists directly onto the sky dome.
- **Live Satellite Swarm:** Worker-threaded `satellite.js` SGP4 propagation with sunlit vs. Earth-shadow orbital track coloring, 72-hour night-visible overhead pass predictions (deduplicated by station family), `ISRO` spacecraft badges, manual TLE refresh, and staleness indicators.
- **Refraction-Matched Target Picking:** Pixel-accurate angular picking (`14px` mouse / `24px` touch) with inverse atmospheric refraction near the horizon.

### Sky Plate Solver, 2-Epoch Blink & Live Atlas (`@skyra/astro-core`, `@skyra/wasm-astrometry`, `@skyra/api`)
- **Hybrid Online-First & Offline WASM Plate Solving:** Extracts star centroids locally on-device (raw photos never leave the browser) and defaults to online `~20 KB` `(x, y, flux)` source-list solving (`POST /api/solve-sources` on Azure Container Apps running isolated `worker_threads` with Rust/WASM acceleration) with automatic offline Web Worker fallback.
- **Multi-Pass Uniformized Quad Indices (`0.14°–80°`):** Bundled `wide`, `mid`, and `deep` SKQI v1 indices (chunked `<= 16 MiB` for Cloudflare Pages' 25 MiB limit) plus optional CDN-hosted `Tycho-2` (`tycho_20`, `tycho_10`, `tycho_05`) and compact octahedral `Gaia DR3` (`gaia_03`, SKQI v2) packs built across 4–12 uniformized HEALPix passes for crowded Milky Way nebulae.
- **Robust Extraction, Distortion & Diagnostics:** Handles JPEG/TIFF/PNG/WebP EXIF and 16-bit FITS headers, orientation-agnostic urban/dark-silhouette horizon auto-masking, TAN-SIP order-2/3 distortion and fisheye projections, off-center `CRPIX`, time/location estimation, source-list (`CSV`/`JSON`) upload, batch auto-tagging, distortion residual diagnostics, and `WCS` / `FITS` / `JSON` / `SVG` / `objs` / `rdls` exports.
- **Photometric Calibration & External Lookups:** Fits a median photometric zero-point from matched catalog stars to report estimated transient apparent magnitudes (`~Vmag ± err`), paired with 1-click **AAVSO VSX**, **SIMBAD**, and **MPC MPChecker** lookup links.
- **2-Epoch WCS Visual Flicker & Nearby Sky Plates:** Reprojects any two overlapping frames (active solve, IndexedDB local history, or Community Atlas plates) into exact RA/Dec pixel alignment with `Flicker` / `Show A` / `Show B` / `Diff |A-B|` modes and clickable transient row crosshairs. Surfaces overlapping community plates in both the solver sidebar (`Nearby Sky Plates`) and Gallery detail view.
- **Skyra Gallery, Cloud Vault & 3D Live Atlas:** Opt-in EXIF/ICCP/XMP-stripped WebP plate publishing verified by HMAC-SHA256 `publishTicket` tokens on Cloudflare D1 + dual-bucket R2 (`skyra-gallery-public` / `skyra-gallery-private`). Includes Firebase Auth Private/Unlisted/Public **My Vault**, local IndexedDB history reopening for full interactive reanalysis, shareable `?plate=` permalinks, 3D dome Live Atlas footprint overlays, author filtering, likes (`sort=likes`), 3-report auto-hide, `X-Moderator-Key` moderation queue, and Privacy/Terms notice.

### Astrophotography, Planning & Hardware Control (`@skyra/web`, `@skyra/api`)
- **Unified 5-Tab Observatory Workspace (`Tonight | Log | Optics | Mount | Layers`):** Consolidated planning panel shared across mobile sheets, desktop Dock popovers, and the desktop Sidebar.
- **Framing, Mosaics, Polar Alignment & SNR:** Camera sensor frames, multi-panel `2x1` / `2x2` / `3x2` mosaic planner with configurable overlap and N.I.N.A JSON export, Bortle-aware sub-exposure / gain SNR estimator, Ocular + Barlow eyepiece view, Telrad rings (`0.5° / 2° / 4°`), and live `Polaris` / `Sigma Octantis` hour-angle polar scope clock dial.
- **"What's Tonight" Guided Wizard, Darkness Timeline & Space Weather:** Bortle-aware and Moon-separation-ranked targets filtered by optics (`Best | Eye | Binos | Scope`), **Astronomical Darkness & Moonless Night** timeline bar, night altitude & airmass curves, Meridian transit / flip countdown timer, Open-Meteo seeing forecast, NOAA SWPC **Space Weather** (`Kp`-index, geomagnetic scale, aurora alert, GOES X-ray class), local solar/lunar eclipse contacts, planet-Moon conjunctions, expandable Wikipedia summaries, and IndexedDB Observation Log (`CSV` + `N.I.N.A JSON` export).
- **GOTO Telescope Bridge:** Connect physical mounts over **ASCOM Alpaca REST** or **WebSerial LX200** for live viewport mount crosshair polling, `Slew`, `Sync`, `Park/Unpark`, and `Abort`.

### Desktop & Mobile UX (`@skyra/web`, `@skyra/mobile`)
- **Switchable Desktop Workspace (`Sidebar` | `Dock`):** Toggle between a fixed right-side `Sidebar` rail and a compact floating `Dock` + corner `Time Pill` without touch-only `Gyro` or `AR` clutter on desktop.
- **Bilingual Search, Global Tooltips & One-Handed Mobile HUD:** Space/hyphen-tolerant and Hindi/Sanskrit-aliased search (`M31`, `Mangal`, `Dhruva`, `Saptarishi`), single global tooltip portal, compact mobile header (`Alt · Az` + 1-tap `FOV` stepper, Location & Bortle 1–9 selector, Share), daytime-only `Night` sky preview, WakeLock / `FLAG_KEEP_SCREEN_ON`, immersive mode (`H`), hardware Volume `+/-` zoom on Android, 1-tap `Mag+Gyro Fusion` alignment, in-app GitHub release update check, and mobile PWA install prompt.

---

## Catalogs & Data Attribution

| Dataset / Service | Usage in Skyra | Source |
| :--- | :--- | :--- |
| **HYG Database v4.1** | 119,600+ stars, coordinates, B-V spectral color, distances, proper motion, `wide`/`mid`/`deep` plate indices | [Astronexus HYG](https://github.com/astronexus/HYG-Database) |
| **Tycho-2 (I/259)** | Optional self-hosted `0.22°–2.10°` narrow-field plate-solving packs (`V <= 11.8`) | [VizieR I/259](https://vizier.cfa.harvard.edu/ftp/cats/I/259/) |
| **Gaia DR3 (ESA)** | Optional self-hosted `0.14°–0.55°` compact SKQI v2 sub-degree plate-solving pack | [ESA Gaia Archive](https://gea.esac.esa.int/) |
| **OpenNGC** | 3,038 deep-sky objects (`V <= 12.8`, Messier, NGC, IC, Collinder, VdB), dimensions, orientation angles | [OpenNGC](https://github.com/mattiaverga/OpenNGC) |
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
│   ├── web/              # React + Vite + Tailwind v4 HUD, plate matcher, gallery/vault, PWA
│   ├── api/              # Hono API (Cloudflare Worker + D1 + dual R2, plus Node/Docker cloud solver)
│   └── mobile/           # Capacitor Android project & Gradle build
├── packages/
│   ├── astro-core/       # Astrometry, plate solver, quad indices, WCS/blink/photometry, Panchang & mount math
│   ├── sky-engine/       # Three.js WebGL layers, Bortle 8-9 GLSL shaders, Live Atlas layer, Web Workers
│   ├── wasm-astrometry/  # Optional Rust/WASM 4D KD-tree, quad verifier & centroid kernel
│   ├── ui/               # Shared accessible UI primitives
│   └── config/           # Shared tsconfig & ESLint presets
├── tools/
│   └── data-pipeline/    # HYG/OpenNGC/Tycho-2/Gaia compilers, CF chunk splitter, benchmark & live smoke check
└── docs/
    └── DEPLOYMENT.md     # Production multi-cloud deployment & CI/CD guide
```

---

## Local Development

Requirements: Node `>=22`, `pnpm >=10` (`packageManager: pnpm@11.5.2`). Optional: Rust + `wasm-pack` for `@skyra/wasm-astrometry`, Java 21 + Android SDK for `@skyra/mobile`.

```bash
pnpm install
pnpm dev
```

Verification & pipeline commands:

```bash
pnpm test
pnpm typecheck
pnpm lint
pnpm build
pnpm --filter @skyra/data-pipeline bench:plate-solver
pnpm --filter @skyra/data-pipeline smoke:live -- --all-parts
```

See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for Cloudflare Pages/Worker/D1/R2, Azure Container Apps OIDC rollout, star-pack builds, and Android APK signing.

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
| `M` | Toggle angular distance ruler |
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

- **Contributing:** See [CONTRIBUTING.md](CONTRIBUTING.md) for development workflows, catalog compilation, and PR checks.
- **Deployment:** See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for production hosting and CI/CD details.
- **Security:** Report security issues privately per [SECURITY.md](SECURITY.md).
- **License:** Released under the [MIT License](LICENSE).
