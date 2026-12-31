# Wigmore Portal app image for docker-compose.yml (local/CI portability only; not a production image, no deploy).
# Single stage on purpose: migrations and the seed run inside this container (payload CLI + tsx), so it keeps dev deps.
FROM node:22-bookworm-slim
WORKDIR /app
RUN chown node:node /app
# Runs (and builds) as the image's unprivileged node user, never root.
USER node
ENV NEXT_TELEMETRY_DISABLED=1
# postinstall (scripts/vendor-monaco.mjs) self-hosts Monaco under public/vendor, so it is copied before npm ci.
COPY --chown=node:node package.json package-lock.json ./
COPY --chown=node:node scripts/vendor-monaco.mjs scripts/vendor-monaco.mjs
RUN npm ci --no-audit --no-fund
COPY --chown=node:node . .
# Build profile is a build-time choice (next.config.mjs refuses dev personas with PORTAL_ENV=production).
ARG PORTAL_DEV_PERSONAS=enabled
ARG PORTAL_ENV=local
# The build needs a PAYLOAD_SECRET to load the Payload config; this placeholder is build-only and never used at
# runtime (the container reads PAYLOAD_SECRET from its environment, which compose requires to be set).
RUN npx payload generate:importmap \
 && PAYLOAD_SECRET=build-only-placeholder-not-a-runtime-secret PORTAL_DEV_PERSONAS=$PORTAL_DEV_PERSONAS PORTAL_ENV=$PORTAL_ENV npx next build
EXPOSE 3000
CMD ["npx", "next", "start", "-p", "3000"]
