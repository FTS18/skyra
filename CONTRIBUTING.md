# Contributing to Skyra

Thanks for contributing to Skyra. This repository is a `pnpm` + Turborepo monorepo written in strict TypeScript.

## Prerequisites

- **Node.js** `>= 22.0.0`
- **pnpm** `>= 10.0.0` (`packageManager: pnpm@11.5.2`)
- **Rust + `wasm-pack`** *(optional, only when rebuilding `packages/wasm-astrometry`)*
- **Java 21 + Android SDK** *(only required when building `@skyra/mobile` APKs)*

## Setup & Local Development

```bash
pnpm install
pnpm dev
```

This runs `@skyra/web` (Vite) and `@skyra/api` (Node `--experimental-strip-types`) in parallel.

## Recompiling Astronomical Catalogs (`@skyra/data-pipeline`)

Compiled binary star tiles (`stars_base.bin`, 648 HEALPix LOD chunks), DSOs, and constellation stick figures live in `apps/web/public/data/`.

To rebuild them from raw sources:

1. Place raw catalog files (`hyg_v41.csv`, `NGC.csv`, and constellation/asterism JSON inputs) inside `tools/data-pipeline/raw/` (gitignored).
2. Run the pipeline compiler:

```bash
pnpm data:compile
pnpm --filter @skyra/data-pipeline build:plate-index
pnpm --filter @skyra/data-pipeline prepare:cf-pages
```

Optional external narrow-field packs (`Tycho-2`, `Gaia DR3`) and benchmarks live in `tools/data-pipeline/package.json` (`build:tycho-pack`, `build:gaia-pack`, `bench:plate-solver`, `smoke:live`).

## Verification Checklist

All pull requests run CI (`verify` job in `.github/workflows/ci-release.yml`) and must pass:

```bash
pnpm test
pnpm typecheck
pnpm lint
pnpm --filter @skyra/data-pipeline bench:plate-solver
pnpm build
```

If touching `packages/wasm-astrometry`, also run `cargo test` inside `packages/wasm-astrometry/`.

## Code Standards

- **Strict TypeScript & ESLint:** Avoid `any` and keep imports explicit (`consistent-type-imports`).
- **Tailwind CSS v4:** Use native CSS variable shorthand such as `bg-(--skyra-surface)` and `border-(--skyra-border)`.
- **Icons Only (No Emojis):** Use `lucide-react` icons in UI and code comments; CI rejects Unicode emoji/symbol ranges (`[\u{1F300}-\u{1FAFF}\u2600-\u27BF]`) inside `apps/`, `packages/`, and `tools/`.
- **25 MiB File Limit:** Keep every file under `apps/web/public/` strictly below `25 MiB` (Cloudflare Pages limit); oversized binary indices are chunked into `<= 16 MiB` parts via `prepare:cf-pages`.
- **Keep Packages Focused:** Place reusable astronomy math in `packages/astro-core`, Three.js/WebGL rendering in `packages/sky-engine`, shared HUD primitives in `packages/ui`, and app state/UI in `apps/web`.
- **No Unignored Secrets or Scratch Dumps:** Keep `.env*` files, keystores, and temporary `diff.txt` patches untracked.
