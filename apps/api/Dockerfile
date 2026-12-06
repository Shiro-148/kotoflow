# syntax=docker/dockerfile:1.7
# ==============================================
# KotoFlow Core API (NestJS 11 + Prisma 6 + FSRS-5)
# Build from monorepo root:
#   docker build -f apps/api/Dockerfile -t kotoflow-api .
# ==============================================

FROM node:22-alpine AS base
ENV CI=true
RUN apk add --no-cache libc6-compat openssl
RUN corepack enable && corepack prepare pnpm@latest --activate
WORKDIR /app

# ----------------------------------------------
# Stage 1: Install workspace dependencies (layer cached)
# ----------------------------------------------
FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/shared-types/package.json ./packages/shared-types/package.json
COPY apps/api/package.json ./apps/api/package.json
RUN pnpm install --frozen-lockfile --filter @kotoflow/api...

# ----------------------------------------------
# Stage 2: Build shared-types, generate Prisma client, compile NestJS, prune devDeps
# ----------------------------------------------
FROM deps AS builder
COPY packages/shared-types ./packages/shared-types
COPY apps/api ./apps/api

RUN pnpm --filter @kotoflow/shared-types build \
  && pnpm --filter @kotoflow/api prisma:generate \
  && pnpm --filter @kotoflow/api build \
  && pnpm prune --prod --no-optional \
  && rm -f /app/apps/api/prisma/seed.ts

# ----------------------------------------------
# Stage 3: Minimal production runtime (non-root node user)
# ----------------------------------------------
FROM node:22-alpine AS runner
RUN apk add --no-cache libc6-compat openssl
WORKDIR /app

ENV NODE_ENV=production
ENV API_PORT=4000
ENV MEDIA_DIR=/app/data/media

# Create writable local media mount point owned by non-root user
RUN mkdir -p /app/data/media && chown -R node:node /app

# Copy pruned workspace modules & built artifacts preserving pnpm symlink layout
COPY --from=builder --chown=node:node /app/package.json ./package.json
COPY --from=builder --chown=node:node /app/node_modules ./node_modules
COPY --from=builder --chown=node:node /app/packages/shared-types/package.json ./packages/shared-types/package.json
COPY --from=builder --chown=node:node /app/packages/shared-types/dist ./packages/shared-types/dist
COPY --from=builder --chown=node:node /app/apps/api/package.json ./apps/api/package.json
COPY --from=builder --chown=node:node /app/apps/api/node_modules ./apps/api/node_modules
COPY --from=builder --chown=node:node /app/apps/api/dist ./apps/api/dist
COPY --from=builder --chown=node:node /app/apps/api/prisma ./apps/api/prisma

WORKDIR /app/apps/api
USER node

EXPOSE 4000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.API_PORT || 4000) + '/api/v1/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "dist/src/main.js"]
