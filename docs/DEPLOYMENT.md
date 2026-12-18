# Skyra Production Deployment Guide

## 1. Local Full-Stack Development
```bash
pnpm install
pnpm dev
```
- Web PWA: `http://localhost:5173` (workspace packages `@skyra/sky-engine`, `@skyra/astro-core`, and `@skyra/ui` are excluded from Vite `optimizeDeps` for direct HMR)
- API Service: `http://localhost:8787` (`/health`, `/api/tle`, `/api/comets`, `/api/wiki`, `/api/weather`, `/api/space-weather`, `/api/alerts`)

## 2. Cloudflare Edge Deployment

### A. API Worker (`apps/api`)
Deploy the Hono edge backend with 15-minute TLE cron warming:
```bash
cd apps/api
npx wrangler deploy
```
Optional secrets (never commit in `wrangler.jsonc`):
```bash
npx wrangler secret put PUSH_VAPID_PUBLIC_KEY
npx wrangler secret put PUSH_VAPID_PRIVATE_KEY
```

### B. Web PWA (`apps/web`)
Set `VITE_API_BASE_URL` to your deployed `skyra-api` Worker URL, build, and deploy static assets:
```bash
VITE_API_BASE_URL=https://skyra-api.<subdomain>.workers.dev pnpm --filter @skyra/web build
cd apps/web
npx wrangler deploy
```

## 3. Android / iOS Native Builds (`apps/mobile`)
```bash
pnpm --filter @skyra/web build
cd apps/mobile
npx cap sync android
npx cap sync ios
```
Register `SkyraSensorPlugin.kt` (Android) / `SkyraSensorPlugin.swift` (iOS) in the Capacitor app shell for 100 Hz native fused orientation.

## 4. Tag-Driven CI & Signed Android APK Release
Pushing a semantic version tag (`v*`, e.g., `v0.4.6` or `v0.5.0`) triggers `.github/workflows/ci-release.yml` to:
1. Run `pnpm test`, `pnpm typecheck`, `pnpm lint`, `pnpm build`, and the source-tree zero-emoji check.
2. Build and sign `skyra-android.apk` with semantic `versionCode` and tag `versionName`.
3. Publish the GitHub Release and update `latest_release.json` on the `ephemeris-data` branch for in-app update checks.
