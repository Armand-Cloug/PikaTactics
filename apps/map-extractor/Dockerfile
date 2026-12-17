# syntax=docker/dockerfile:1.12
# ─────────────────────────────────────────────────────────────────────────────
# Image map-extractor — ghcr.io/armand-cloug/pika-tactics/map-extractor
# Extraction des radars depuis les fichiers de CS2 (ADR 0012).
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

# Source2Viewer-CLI (MIT) : version et empreintes dans tools/source2viewer.env,
# archive et licence vérifiées (SHA-256) avant décompression.
FROM ${NODE_IMAGE} AS tools
RUN apt-get update \
 && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends ca-certificates curl unzip \
 && rm -rf /var/lib/apt/lists/*
COPY apps/map-extractor/tools/source2viewer.env /tmp/source2viewer.env
RUN set -eu; . /tmp/source2viewer.env; \
    base="https://github.com/ValveResourceFormat/ValveResourceFormat"; \
    curl -fsSL --proto '=https' -o /tmp/cli.zip "$base/releases/download/$S2V_VERSION/cli-linux-x64.zip"; \
    curl -fsSL --proto '=https' -o /tmp/LICENSE "https://raw.githubusercontent.com/ValveResourceFormat/ValveResourceFormat/$S2V_VERSION/LICENSE"; \
    echo "$S2V_ZIP_SHA256  /tmp/cli.zip" | sha256sum -c -; \
    echo "$S2V_LICENSE_SHA256  /tmp/LICENSE" | sha256sum -c -; \
    mkdir -p /opt/source2viewer; \
    unzip -q /tmp/cli.zip -d /opt/source2viewer; \
    cp /tmp/LICENSE /opt/source2viewer/LICENSE; \
    printf '%s\n' "$S2V_VERSION" > /opt/source2viewer/VERSION; \
    chmod 755 /opt/source2viewer/Source2Viewer-CLI; \
    chmod 644 /opt/source2viewer/*.so /opt/source2viewer/LICENSE /opt/source2viewer/THIRD_PARTY_NOTICES.txt /opt/source2viewer/VERSION

# Sous-ensemble minimal du monorepo nécessaire au service.
FROM base AS pruner
RUN npm install --global --ignore-scripts turbo@2.11.17
COPY . .
RUN turbo prune @pika-tactics/map-extractor --docker

FROM base AS builder
COPY --from=pruner /repo/out/json/ ./
# --ignore-scripts : aucun script d'installation tiers n'est exécuté.
RUN --mount=type=cache,target=/root/.npm npm ci --ignore-scripts
COPY --from=pruner /repo/out/full/ ./
COPY tsconfig.base.json ./
RUN npx turbo run build --filter=@pika-tactics/map-extractor

FROM base AS prod-deps
COPY --from=pruner /repo/out/json/ ./
RUN --mount=type=cache,target=/root/.npm npm ci --omit=dev --omit=optional --ignore-scripts

FROM ${NODE_IMAGE} AS runner
# Sécurité : correctifs Debian publiés après l'image Node, puis retrait des
# gestionnaires de paquets livrés avec Node (npm, corepack, yarn).
RUN apt-get update \
 && DEBIAN_FRONTEND=noninteractive apt-get upgrade -y --no-install-recommends \
 && rm -rf /var/lib/apt/lists/* \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /opt/yarn-* \
      /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg
ARG APP_VERSION=0.0.0-dev
ARG APP_COMMIT=unknown
LABEL fr.cloug.project="pika-tactics" \
      org.opencontainers.image.title="pika-tactics-map-extractor" \
      org.opencontainers.image.source="https://github.com/armand-cloug/pika-tactics" \
      org.opencontainers.image.version="${APP_VERSION}" \
      org.opencontainers.image.revision="${APP_COMMIT}"
ENV NODE_ENV=production \
    S2V_CLI_PATH=/opt/source2viewer/Source2Viewer-CLI \
    WORK_DIR=/tmp \
    HEALTH_FILE=/tmp/map-extractor.alive \
    DOTNET_SYSTEM_GLOBALIZATION_INVARIANT=1 \
    DOTNET_CLI_TELEMETRY_OPTOUT=1 \
    APP_VERSION=${APP_VERSION} \
    APP_COMMIT=${APP_COMMIT}
COPY --from=tools /opt/source2viewer /opt/source2viewer
WORKDIR /repo
COPY --from=prod-deps /repo/node_modules ./node_modules
COPY --from=builder /repo/apps/map-extractor/package.json ./apps/map-extractor/package.json
COPY --from=builder /repo/apps/map-extractor/dist ./apps/map-extractor/dist
WORKDIR /repo/apps/map-extractor
# Code, dépendances et outil appartiennent à root (lecture seule pour le processus).
USER node
# Aucun port : le service interroge l'API. Santé = fichier touché à chaque cycle.
HEALTHCHECK --interval=15s --timeout=3s --start-period=20s --retries=3 \
  CMD ["node", "-e", "const s=require('fs').statSync(process.env.HEALTH_FILE);process.exit(Date.now()-s.mtimeMs<60000?0:1)"]
CMD ["node", "dist/main.js"]
