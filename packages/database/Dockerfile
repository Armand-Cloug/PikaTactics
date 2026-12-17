# syntax=docker/dockerfile:1.12
# ─────────────────────────────────────────────────────────────────────────────
# Image de migration — ghcr.io/armand-cloug/pika-tactics/migrate
# Exécute `prisma migrate deploy` (jamais `db push`) puis s'arrête.
# Lancée explicitement par le déploiement, jamais au démarrage de l'API.
# ─────────────────────────────────────────────────────────────────────────────
ARG NODE_IMAGE=node:22-bookworm-slim@sha256:bb1bfa8eeb0ecbb463fc52f1b689d147b73f53cc57ab6cf0d22eb27504e27070

FROM ${NODE_IMAGE} AS base
ENV TURBO_TELEMETRY_DISABLED=1 \
    NPM_CONFIG_UPDATE_NOTIFIER=false \
    NPM_CONFIG_FUND=false \
    NPM_CONFIG_AUDIT=false \
    CHECKPOINT_DISABLE=1 \
    PRISMA_HIDE_UPDATE_MESSAGE=1
# openssl : détection de plateforme du moteur de schéma Prisma. upgrade :
# correctifs de sécurité Debian publiés après l'image Node.
RUN apt-get update \
 && DEBIAN_FRONTEND=noninteractive apt-get upgrade -y --no-install-recommends \
 && apt-get install -y --no-install-recommends openssl ca-certificates \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /repo

FROM base AS pruner
RUN npm install --global --ignore-scripts turbo@2.11.17
COPY . .
RUN turbo prune @pika-tactics/database --docker

FROM base AS deps
COPY --from=pruner /repo/out/json/ ./
RUN --mount=type=cache,target=/root/.npm npm ci --ignore-scripts \
 # Seul script autorisé : téléchargement du moteur de schéma Prisma (migrate).
 && npm rebuild @prisma/engines prisma

FROM base AS runner
# Retrait des gestionnaires de paquets livrés avec Node (npm, corepack, yarn),
# inutiles à l'exécution et porteurs de dépendances vulnérables.
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /opt/yarn-* \
      /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg
ARG APP_VERSION=0.0.0-dev
ARG APP_COMMIT=unknown
LABEL fr.cloug.project="pika-tactics" \
      org.opencontainers.image.title="pika-tactics-migrate" \
      org.opencontainers.image.source="https://github.com/armand-cloug/pika-tactics" \
      org.opencontainers.image.version="${APP_VERSION}" \
      org.opencontainers.image.revision="${APP_COMMIT}"
ENV NODE_ENV=production APP_VERSION=${APP_VERSION}
WORKDIR /repo
COPY --from=deps /repo/node_modules ./node_modules
COPY packages/database/package.json packages/database/prisma.config.ts ./packages/database/
COPY packages/database/prisma/schema.prisma ./packages/database/prisma/schema.prisma
COPY packages/database/prisma/migrations ./packages/database/prisma/migrations
WORKDIR /repo/packages/database
USER node
ENTRYPOINT ["node", "/repo/node_modules/prisma/build/index.js"]
CMD ["migrate", "deploy"]
