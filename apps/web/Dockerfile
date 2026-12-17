# syntax=docker/dockerfile:1.12
# ─────────────────────────────────────────────────────────────────────────────
# Image web Next.js (sortie standalone) — ghcr.io/armand-cloug/pika-tactics/web
# Contexte de build : racine du dépôt (examples/ exclu par .dockerignore).
# ─────────────────────────────────────────────────────────────────────────────
ARG NODE_IMAGE=node:22-bookworm-slim@sha256:bb1bfa8eeb0ecbb463fc52f1b689d147b73f53cc57ab6cf0d22eb27504e27070

FROM ${NODE_IMAGE} AS base
ENV TURBO_TELEMETRY_DISABLED=1 \
    NEXT_TELEMETRY_DISABLED=1 \
    NPM_CONFIG_UPDATE_NOTIFIER=false \
    NPM_CONFIG_FUND=false \
    NPM_CONFIG_AUDIT=false
WORKDIR /repo

FROM base AS pruner
RUN npm install --global --ignore-scripts turbo@2.11.17
COPY . .
RUN turbo prune @pika-tactics/web --docker

FROM base AS builder
COPY --from=pruner /repo/out/json/ ./
RUN --mount=type=cache,target=/root/.npm npm ci --ignore-scripts
COPY --from=pruner /repo/out/full/ ./
COPY tsconfig.base.json ./
# Cible de la réécriture /api (repli sans Traefik), figée au build.
ARG API_INTERNAL_URL=http://api:4000
ENV API_INTERNAL_URL=${API_INTERNAL_URL}
RUN npx turbo run build --filter=@pika-tactics/web

FROM ${NODE_IMAGE} AS runner
# Sécurité : correctifs Debian publiés après l'image Node, puis retrait des
# gestionnaires de paquets livrés avec Node (npm, corepack, yarn), inutiles à
# l'exécution et porteurs de dépendances vulnérables.
RUN apt-get update \
 && DEBIAN_FRONTEND=noninteractive apt-get upgrade -y --no-install-recommends \
 && rm -rf /var/lib/apt/lists/* \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /opt/yarn-* \
      /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg
ARG APP_VERSION=0.0.0-dev
ARG APP_COMMIT=unknown
LABEL fr.cloug.project="pika-tactics" \
      org.opencontainers.image.title="pika-tactics-web" \
      org.opencontainers.image.source="https://github.com/armand-cloug/pika-tactics" \
      org.opencontainers.image.version="${APP_VERSION}" \
      org.opencontainers.image.revision="${APP_COMMIT}"
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=0.0.0.0 \
    PORT=3000 \
    APP_VERSION=${APP_VERSION} \
    APP_COMMIT=${APP_COMMIT}
WORKDIR /app
COPY --from=builder /repo/apps/web/.next/standalone ./
COPY --from=builder /repo/apps/web/.next/static ./apps/web/.next/static
COPY --from=builder /repo/apps/web/public ./apps/web/public
# Seul le cache Next est inscriptible (monté en tmpfs en production).
RUN mkdir -p apps/web/.next/cache && chown -R node:node apps/web/.next/cache
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=3s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "apps/web/server.js"]
