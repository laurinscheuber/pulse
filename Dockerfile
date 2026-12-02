# syntax=docker/dockerfile:1

# -----------------------------------------------------------------------------
# Stage 1: Build Next.js standalone bundle natively on BUILDPLATFORM
# (Runs once on host arch instead of slow/flaky QEMU emulation for arm64)
# -----------------------------------------------------------------------------
FROM --platform=$BUILDPLATFORM node:22-alpine AS builder
RUN apk add --no-cache libc6-compat python3 make g++
WORKDIR /app

ENV NEXT_TELEMETRY_DISABLED=1
ENV NODE_OPTIONS="--max-old-space-size=1536"

COPY package.json package-lock.json* ./
RUN npm ci

COPY . .
RUN npm run build

# -----------------------------------------------------------------------------
# Stage 2: Fetch/build target-arch better-sqlite3 native addon (amd64 & arm64)
# -----------------------------------------------------------------------------
FROM node:22-alpine AS native-deps
RUN apk add --no-cache libc6-compat python3 make g++
WORKDIR /native

COPY --from=builder /app/node_modules/better-sqlite3/package.json /tmp/bs3-pkg.json
RUN BS3_VER=$(node -p "require('/tmp/bs3-pkg.json').version") \
  && npm init -y >/dev/null 2>&1 \
  && npm install --omit=dev "better-sqlite3@${BS3_VER}"

# -----------------------------------------------------------------------------
# Stage 3: Minimal production runtime (supports amd64 VPS & arm64 Mac mini)
# -----------------------------------------------------------------------------
FROM node:22-alpine AS runner
WORKDIR /app

# tzdata ensures node-cron respects TZ (e.g. Europe/Berlin) inside Alpine
RUN apk add --no-cache libc6-compat tzdata

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV HOSTNAME=0.0.0.0
ENV PORT=3000
ENV DATABASE_PATH=/app/data/dashboard.db
ENV TZ=Europe/Berlin

RUN addgroup --system --gid 1001 nodejs \
  && adduser --system --uid 1001 nextjs \
  && mkdir -p /app/data \
  && chown -R nextjs:nodejs /app/data

# Copy Next.js standalone server, static assets, and public PWA icons/favicon
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
COPY --from=builder --chown=nextjs:nodejs /app/public ./public

# Copy target-architecture better-sqlite3 binary & its tiny JS dependencies
COPY --from=native-deps --chown=nextjs:nodejs /native/node_modules ./node_modules_bs3
RUN cp -a ./node_modules_bs3/. ./node_modules/ && rm -rf ./node_modules_bs3

VOLUME ["/app/data"]

USER nextjs
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/api/health || exit 1

CMD ["node", "server.js"]
