# syntax=docker/dockerfile:1

# API and separately admitted workers. ops/vps/build-image adds the verified web artifact.
# No credentials, migration jobs or frontend build in the serving image.

FROM node:22.24.0-bookworm-slim@sha256:3f85f6ebae3420802287ac84c5d8f12390b5b594d1348c23940151ea59a2e3e6 AS base
FROM base AS deps
WORKDIR /app
ENV PNPM_HOME=/pnpm
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile --prod

FROM base AS runtime
ARG BUILD_SHA
LABEL org.opencontainers.image.revision=$BUILD_SHA
WORKDIR /app
ENV NODE_ENV=production
ENV APP_ENV=production
ENV SKIP_FRONTEND=true
ENV PORT=5000
RUN groupadd --system app && useradd --system --gid app --no-create-home app
COPY --from=deps /app/node_modules ./node_modules
COPY package.json tsconfig.json ./
COPY shared ./shared
COPY server ./server
COPY scripts/runTransactionalEmailSupervisor.ts scripts/emailWorkerSupervisor.ts scripts/runLeadDeliveryWorker.ts scripts/launchWorkerAdmission.ts scripts/launchWorkerAdmissionCheck.ts ./scripts/
COPY drizzle ./drizzle
COPY docs/database-authority ./docs/database-authority
COPY data/place-url-projection-national-v0.1.json ./data/place-url-projection-national-v0.1.json
COPY data/place-admission-territories.v0.2/territory-registry.v0.2.json ./data/place-admission-territories.v0.2/territory-registry.v0.2.json
COPY data/place-centroids-gauteng-v0.1.json ./data/place-centroids-gauteng-v0.1.json
RUN chown -R app:app /app
USER app
EXPOSE 5000
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:5000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "--import", "tsx", "server/_core/start.ts"]
