# Skyra

Performance-first 3D planetarium, sky map, and astrophotography planner across Desktop Web, Mobile PWA, and native iOS/Android.

## Workspace Layout

- `apps/web`: Production web application (landing/SEO + `/sky` interactive 3D planetarium + PWA)
- `apps/mobile`: Capacitor iOS & Android shells with native fused-sensor & CameraX/AVFoundation AR plugins
- `apps/api`: Lightweight edge/backend API for TLE satellite caching, cloud-cover weather, and pass alerts
- `packages/sky-engine`: Pure imperative Three.js (WebGL2/WebGPU) rendering engine, custom GLSL shaders, LOD streaming, and Web Workers (zero UI framework coupling)
- `packages/astro-core`: Shared astronomical coordinate math (`RA/Dec <-> Alt/Az`), quaternion sensor fusion, and binary `.bin` catalog decoders
- `packages/ui`: Shared accessible UI primitives and design tokens
- `packages/config`: Shared TypeScript, ESLint, Prettier, and Tailwind configuration
- `tools/data-pipeline`: Offline CLI compiler converting HYG/Hipparcos/Gaia catalogs and textures into `.bin` chunks and `.ktx2` GPU textures
- `docs`: Architecture specs and API documentation

## Performance Targets

- Cold start: `< 1.2s`
- Frame time: `< 8ms` (120Hz capable on desktop, steady 60 FPS on mid-range mobile)
- Main-thread JS heap: `< 120MB`
- Zero React/UI re-renders or GC allocations inside the 3D render loop

See [ROADMAP.md](./ROADMAP.md) for the full phase-by-phase plan and [DECISIONS.md](./DECISIONS.md) for architectural decisions.
