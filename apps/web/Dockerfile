# syntax=docker/dockerfile:1.7
# ==============================================
# KotoFlow Web Client (Next.js 15 App Router — output: 'standalone')
# Build from monorepo root:
#   docker build -f apps/web/Dockerfile \
#     --build-arg NEXT_PUBLIC_API_URL=https://api.example.com/api/v1 \
#     --build-arg NEXT_PUBLIC_MEDIA_BASE_URL=https://media.example.com \
#     -t kotoflow-web .
# ==============================================

FROM node:22-alpine AS base
ENV CI=true
RUN apk add --no-cache libc6-compat
RUN corepack enable && corepack prepare pnpm@latest --activate
WORKDIR /app

# ----------------------------------------------
# Stage 1: Install workspace dependencies (layer cached)
# ----------------------------------------------
FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/shared-types/package.json ./packages/shared-types/package.json
COPY apps/web/package.json ./apps/web/package.json
RUN pnpm install --frozen-lockfile --filter @kotoflow/web...

# ----------------------------------------------
# Stage 2: Build shared-types & Next.js standalone bundle
# ----------------------------------------------
FROM deps AS builder
COPY packages/shared-types ./packages/shared-types
COPY apps/web ./apps/web

ARG NEXT_PUBLIC_API_URL=http://localhost:4000/api/v1
ARG NEXT_PUBLIC_MEDIA_BASE_URL=http://localhost:4000

ENV NEXT_PUBLIC_API_URL=${NEXT_PUBLIC_API_URL}
ENV NEXT_PUBLIC_MEDIA_BASE_URL=${NEXT_PUBLIC_MEDIA_BASE_URL}
ENV NEXT_OUTPUT_STANDALONE=1
ENV NEXT_TELEMETRY_DISABLED=1

RUN mkdir -p /app/apps/web/public \
  && pnpm --filter @kotoflow/shared-types build \
  && pnpm --filter @kotoflow/web build

# ----------------------------------------------
# Stage 3: Minimal standalone runtime (non-root nextjs user)
# ----------------------------------------------
FROM node:22-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
ENV HOSTNAME=0.0.0.0

RUN addgroup --system --gid 1001 nodejs \
  && adduser --system --uid 1001 --ingroup nodejs nextjs

# Standalone output from pnpm monorepo places server at apps/web/server.js
COPY --from=builder --chown=nextjs:nodejs /app/apps/web/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=builder --chown=nextjs:nodejs /app/apps/web/public ./apps/web/public

USER nextjs

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "apps/web/server.js"]
