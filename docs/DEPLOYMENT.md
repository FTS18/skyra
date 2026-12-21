# Skyra Production Deployment Guide

## 1. Local Full-Stack Development

```bash
pnpm install
pnpm dev
```

- Web PWA: `http://localhost:5173` (workspace packages `@skyra/sky-engine`, `@skyra/astro-core`, and `@skyra/ui` are excluded from Vite `optimizeDeps` for direct HMR)
- API Service: `http://localhost:8787` (`/health`, `/api/tle`, `/api/comets`, `/api/wiki`, `/api/weather`, `/api/space-weather`, `/api/alerts`, `/api/solve-sources`, `/api/gallery`)

## 2. Production Architecture

| Component | Live Target | Deploy Trigger |
| :--- | :--- | :--- |
| **Web PWA** | `https://skyra.pages.dev/` (mirror: GitHub Pages) | `.github/workflows/ci-release.yml` (`deploy-pages` + optional `deploy-cf-pages`) |
| **Star Pack CDN** | `https://skyra-packs.pages.dev/` (`<= 16 MiB` chunks) | Manual rebuild/upload when catalogs change |
| **Edge API + Gallery** | `https://skyra-api.dubeyananay.workers.dev` (D1 + dual R2) | `.github/workflows/deploy-api.yml` (`deploy-worker`) |
| **Cloud Plate Solver** | `https://skyra-api.salmonground-9be6f841.eastasia.azurecontainerapps.io` | GHCR push + OIDC rollout in `deploy-api.yml` (`deploy-azure`) |
| **Android APK** | GitHub Releases (`skyra-android.apk`) | `ci-release.yml` (`android-apk`, `v*` tags & app changes) |

## 3. Cloudflare Edge Deployment (`apps/api` & `apps/web`)

### A. Worker, D1 Migrations & Dual R2 Buckets (`apps/api`)
Migrations live in `apps/api/migrations/` (`0001_gallery.sql`, `0002_auth_vault.sql`, `0003_plate_transients.sql`, `0004_gallery_community.sql`) and bind `GALLERY_DB`, `GALLERY_PUBLIC_R2` (`skyra-gallery-public`), and `GALLERY_PRIVATE_R2` (`skyra-gallery-private`) in `apps/api/wrangler.jsonc`.

```bash
npx --yes wrangler d1 migrations apply skyra-gallery-db --remote --config apps/api/wrangler.jsonc
npx --yes wrangler deploy --config apps/api/wrangler.jsonc
```

Worker secrets (never commit in `wrangler.jsonc`):

```bash
npx wrangler secret put SKYRA_PUBLISH_SECRET --config apps/api/wrangler.jsonc
npx wrangler secret put GALLERY_MODERATOR_KEY --config apps/api/wrangler.jsonc
npx wrangler secret put PUSH_VAPID_PUBLIC_KEY --config apps/api/wrangler.jsonc
npx wrangler secret put PUSH_VAPID_PRIVATE_KEY --config apps/api/wrangler.jsonc
```

### B. Web PWA (`apps/web`)
Set public `VITE_*` variables (`VITE_API_BASE_URL`, `VITE_GALLERY_API_BASE_URL`, `VITE_PLATE_PACK_BASE_URL`, and `VITE_FIREBASE_*` keys), build, and deploy:

```bash
pnpm run build
npx --yes wrangler pages deploy apps/web/dist --project-name=skyra --branch=main
```

### C. Uniformized Star Packs (`skyra-packs.pages.dev`)
Rebuild bundled indices (`wide`/`mid`/`deep`, chunked `<= 16 MiB` for Cloudflare Pages' 25 MiB limit) and optional `Tycho-2` / `Gaia DR3` CDN packs:

```bash
pnpm --filter @skyra/data-pipeline build:plate-index
pnpm --filter @skyra/data-pipeline build:tycho-pack -- --input=.cache/tycho2 --out=dist/tycho-packs
NODE_OPTIONS="--max-old-space-size=6144" pnpm --filter @skyra/data-pipeline build:gaia-pack -- --input=.cache/gaia --out=dist/tycho-packs
pnpm --filter @skyra/data-pipeline prepare:cf-pages
npx --yes wrangler pages deploy tools/data-pipeline/dist/cf-pages-packs --project-name=skyra-packs --branch=main
```

## 4. Azure Container Apps (`apps/api/Dockerfile`)

`deploy-api.yml` runs `cargo test` in `packages/wasm-astrometry` (with `Swatinem/rust-cache`), compiles the Rust/WASM kernel, builds and pushes `ghcr.io/fts18/skyra-api:<sha>` (and `:latest`), and rolls out the SHA-pinned revision via passwordless GitHub OIDC (`azure/login@v2` + `az containerapp update`).

Required Azure/container environment variables: `SKYRA_PACK_BASE_URL`, `SKYRA_PACK_CACHE_DIR`, `SKYRA_PACK_LRU_MAX`, `SKYRA_PUBLISH_SECRET` (matching the Worker secret so minted `publishTicket` signatures verify on `/api/gallery/publish`).

## 5. GitHub Actions Variables & Secrets

- **Variables (`vars.*`, non-secret):**
  - `VITE_API_BASE_URL`, `VITE_GALLERY_API_BASE_URL`, `VITE_PLATE_PACK_BASE_URL`, `VITE_FIREBASE_*`
  - `CLOUDFLARE_DEPLOY_ENABLED` (`true` to enable D1 migrations, Worker deploy, and CF Pages deploy)
  - `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID`, `AZURE_RESOURCE_GROUP`, `AZURE_CONTAINER_APP_NAME`
- **Secrets (`secrets.*`):**
  - `CLOUDFLARE_API_TOKEN` (scoped to D1 Edit, Workers Scripts Edit, Cloudflare Pages Edit) & `CLOUDFLARE_ACCOUNT_ID`
  - `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`

> Note for Windows PowerShell 5.1: pass secrets via `gh secret set <NAME> --body "<VALUE>"` rather than piping (`$val | gh secret set`) to avoid prepending a UTF-8 BOM (`\uFEFF`).

## 6. Verification & Automated Smoke Checks

```bash
pnpm --filter @skyra/data-pipeline smoke:live -- --all-parts
pnpm --filter @skyra/data-pipeline bench:plate-solver
```

`.github/workflows/live-smoke.yml` runs weekly (Mondays `03:30 UTC`) and after Azure rollouts, asserting HTTP `200`, valid JSON schemas, single `Access-Control-Allow-Origin: *` headers, and `< 25 MiB` chunk sizes across all star-pack parts.

## 7. Android / iOS Native Builds (`apps/mobile`)

```bash
pnpm --filter @skyra/web build
pnpm --filter @skyra/mobile sync:android
cd apps/mobile/android && ./gradlew assembleDebug
```

Pushing a semantic tag (`v*`) triggers `ci-release.yml` to sign `skyra-android.apk`, create a GitHub Release, and update `latest_release.json` on the `ephemeris-data` branch (serialized with `sync-ephemeris.yml` via the shared `ephemeris-data-branch` concurrency group).
