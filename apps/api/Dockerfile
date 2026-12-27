# One image for both processes (TRD 3.2):
#   api:    node dist/main.js     (default)
#   worker: node dist/worker.js
#   migrate: npx prisma migrate deploy   (one-off task during deploy)
# Build from the repository root: docker build -f apps/api/Dockerfile .

FROM node:24-alpine3.21 AS base
RUN apk add --no-cache openssl && corepack enable
WORKDIR /repo

FROM base AS build
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json .npmrc* ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/api/prisma apps/api/prisma
RUN pnpm install --frozen-lockfile --filter @hajjly/api... --ignore-scripts
COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/api apps/api
RUN pnpm --filter @hajjly/api exec prisma generate \
 && pnpm --filter @hajjly/shared build \
 && pnpm --filter @hajjly/api build \
 && pnpm --filter @hajjly/api deploy --prod /out \
 && cd /out && ./node_modules/.bin/prisma generate

FROM node:24-alpine3.21 AS runtime
RUN apk add --no-cache openssl tini wget
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /out ./
USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:4000/api/v1/health/live || exit 1
ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "dist/main.js"]
