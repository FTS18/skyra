# Skyra Production Deployment Guide

## 1. Local Full-Stack Development
```bash
pnpm install
pnpm dev
```
- Web PWA: `http://localhost:5173`
- API Service: `http://localhost:8787` (`/health`, `/api/tle`, `/api/wiki`, `/api/weather`, `/api/alerts`)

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
