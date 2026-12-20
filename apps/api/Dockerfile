FROM node:22-slim AS base

ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable

WORKDIR /app

# Copy workspace manifests first for deterministic dependency layer caching.
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY packages/config/package.json packages/config/package.json
COPY packages/astro-core/package.json packages/astro-core/package.json
COPY apps/api/package.json apps/api/package.json

RUN pnpm install --frozen-lockfile --filter @skyra/api...

# Copy only API + astro-core + precompiled Rust WASM + bundled astrometry indices (~118 MiB).
COPY packages/config packages/config
COPY packages/astro-core packages/astro-core
COPY packages/wasm-astrometry/pkg packages/wasm-astrometry/pkg
COPY apps/api apps/api
COPY apps/web/public/data/astrometry apps/web/public/data/astrometry
COPY apps/web/public/data/stars_names.json apps/web/public/data/stars_names.json
COPY apps/web/public/data/dsos.json apps/web/public/data/dsos.json

RUN mkdir -p /data/skyra-packs && chown -R node:node /app /data/skyra-packs

USER node

ENV NODE_ENV=production
ENV PORT=8787
ENV SKYRA_PACK_BASE_URL=https://skyra-packs.pages.dev/
ENV SKYRA_PACK_CACHE_DIR=/data/skyra-packs
ENV SKYRA_PACK_LRU_MAX=1

EXPOSE 8787

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 8787) + '/health').then(r => { if (!r.ok) process.exit(1); }).catch(() => process.exit(1))"

CMD ["node", "--experimental-strip-types", "apps/api/src/index.ts"]
