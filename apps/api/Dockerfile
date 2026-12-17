# syntax=docker/dockerfile:1.12
# ─────────────────────────────────────────────────────────────────────────────
# Image API Fastify — ghcr.io/armand-cloug/pika-tactics/api
# Contexte de build : racine du dépôt (examples/ exclu par .dockerignore).
# Construite en CI uniquement pour les environnements distants.
# ─────────────────────────────────────────────────────────────────────────────
ARG NODE_IMAGE=node:22-bookworm-slim@sha256:bb1bfa8eeb0ecbb463fc52f1b689d147b73f53cc57ab6cf0d22eb27504e27070

FROM ${NODE_IMAGE} AS base
ENV TURBO_TELEMETRY_DISABLED=1 \
    NPM_CONFIG_UPDATE_NOTIFIER=false \
    NPM_CONFIG_FUND=false \
    NPM_CONFIG_AUDIT=false
WORKDIR /repo

# Sous-ensemble minimal du monorepo nécessaire à l'API.
FROM base AS pruner
RUN npm install --global --ignore-scripts turbo@2.11.17
COPY . .
RUN turbo prune @pika-tactics/api --docker

FROM base AS builder
COPY --from=pruner /repo/out/json/ ./
# --ignore-scripts : aucun script d'installation tiers n'est exécuté.
RUN --mount=type=cache,target=/root/.npm npm ci --ignore-scripts
COPY --from=pruner /repo/out/full/ ./
COPY tsconfig.base.json ./
RUN npm run generate -w @pika-tactics/database \
 && npx turbo run build --filter=@pika-tactics/api

FROM base AS prod-deps
COPY --from=pruner /repo/out/json/ ./
RUN --mount=type=cache,target=/root/.npm npm ci --omit=dev --omit=optional --ignore-scripts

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
      org.opencontainers.image.title="pika-tactics-api" \
      org.opencontainers.image.source="https://github.com/armand-cloug/pika-tactics" \
      org.opencontainers.image.version="${APP_VERSION}" \
      org.opencontainers.image.revision="${APP_COMMIT}"
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=4000 \
    APP_VERSION=${APP_VERSION} \
    APP_COMMIT=${APP_COMMIT}
WORKDIR /repo
COPY --from=prod-deps /repo/node_modules ./node_modules
COPY --from=builder /repo/apps/api/package.json ./apps/api/package.json
COPY --from=builder /repo/apps/api/dist ./apps/api/dist
WORKDIR /repo/apps/api
# Fonds de carte téléversés : seul répertoire inscriptible (volume persistant).
RUN mkdir -p /data/assets && chown node:node /data/assets && chmod 750 /data/assets
# Code et dépendances appartiennent à root (lecture seule pour le processus).
USER node
EXPOSE 4000
HEALTHCHECK --interval=15s --timeout=3s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||4000)+'/api/health/live').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "dist/server.js"]
