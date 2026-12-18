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
- **Sky Cultures, Artwork & Coordinate Grids:** Switch between `Western IAU` (88 constellations + translucent celestial silhouette artwork overlay), `Indian Nakshatras`, `Chinese 28 Xiu`, and `Classical Greek` with `Alt/Az`, `RA/Dec`, and `Meridian` grids.
- **Live Satellite Swarm:** Worker-threaded `satellite.js` SGP4 propagation with sunlit vs. Earth-shadow orbital track coloring and 72-hour overhead pass / flare predictions.
- **Refraction-Matched Target Picking:** Pixel-accurate angular picking (`14px` mouse / `24px` touch) with inverse atmospheric refraction near the horizon so taps and clicks land directly on the rendered object.

### Astrophotography & Hardware Control (`@skyra/web`)
- **Framing, Mosaics & Polar Alignment:** Camera sensor frames, multi-panel `2x1` / `2x2` / `3x2` mosaic planner with configurable overlap and N.I.N.A JSON export, Ocular + Barlow eyepiece view, Telrad rings (`0.5° / 2° / 4°`), and live `Polaris` / `Sigma Octantis` hour-angle polar scope clock dial.
- **"What's Tonight" Guided Wizard & Planner:** Bortle-aware and Moon-separation-ranked target recommendations filtered by optics (`Best | Eye | Binos | Scope`), night altitude & airmass curves, Meridian transit / flip countdown timer, Open-Meteo seeing forecast, local solar eclipse contacts (`C1 / Max / C4`), planet-Moon conjunctions, and IndexedDB Observation Log (`CSV` + `N.I.N.A JSON` export).
- **GOTO Telescope Bridge:** Connect physical mounts over **ASCOM Alpaca REST** or **WebSerial LX200** for live viewport mount crosshair polling, `Slew`, `Sync`, `Park/Unpark`, and `Abort`.

### Mobile & Touch UX (`@skyra/web`, `@skyra/mobile`)
- **One-Handed Header & Dock:** Compact top header (`Alt · Az` + 1-tap `FOV` zoom stepper, Location sheet trigger, Share) paired with an aligned bottom dock featuring thumb-reachable Search and a daytime-only normal night sky preview (`Night`).
- **Native Field Controls & PWA Install:** Android `FLAG_KEEP_SCREEN_ON` + Web WakeLock, sticky edge-to-edge immersive mode (`H` or `Immersive Sky`), hardware Volume `+/-` zoom on Android, 1-tap `Mag+Gyro Fusion` alignment (`Align Moon` / `Polaris`), and a subtle mobile PWA install prompt.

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
| **Open-Meteo & Wikimedia** | Cloud/transparency seeing forecasts and celestial encyclopedia summaries | [Open-Meteo](https://open-meteo.com/) · [Wikipedia REST](https://www.mediawiki.org/wiki/API:REST_API) |

---

## Monorepo Structure

```text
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
| `I` | Toggle Constellation Artwork silhouette overlay |
| `H` | Toggle Immersive Sky mode (hide/show HUD) |
| `P` | Toggle Astro Planner drawer |
| `N` | Toggle normal night sky preview *(available during daytime)* |
| `Esc` | Clear active selection / close open dialogs |

---

## Contributing, Security & License

- **Contributing:** See [CONTRIBUTING.md](CONTRIBUTING.md) for development workflows, catalog compilation (`pnpm data:compile`), and PR checks.
- **Security:** Report security issues privately per [SECURITY.md](SECURITY.md).
- **License:** Released under the [MIT License](LICENSE).
