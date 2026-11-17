# 28-MAKTAB website + API — production image (serves web/ and the API for the website and the
# mobile app). The Telegram bots are a SEPARATE image: bot/Dockerfile. The mobile app (mobile/) is
# built with Expo and is not part of any image.
#   docker build -t maktab28-site .

# ---------- 1) Build (tokens check → core → server → web) ----------
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json tsconfig.node.json ./
COPY packages/tokens/package.json packages/tokens/
COPY packages/core/package.json packages/core/
COPY server/package.json server/
COPY web/package.json web/
RUN npm ci --no-audit --no-fund
COPY packages/tokens packages/tokens
COPY packages/core packages/core
COPY server server
COPY web web
RUN npm run build:site

# ---------- 2) Production dependencies of the server (and the shared core) only ----------
FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/core/package.json packages/core/
COPY server/package.json server/
RUN npm ci --omit=dev --workspace=server --no-audit --no-fund

# ---------- 3) Runtime ----------
FROM node:22-alpine
ENV NODE_ENV=production HOST=0.0.0.0 PORT=4000
# pg_dump / pg_restore for the daily backups, their restore tests and moving a school's data here (same
# major version as the database image in docker-compose.yml: postgres:18); ffmpeg makes live-lesson and
# meeting recordings playable on every phone and adds their 360p copy (docs/LIVE.md).
RUN apk add --no-cache postgresql18-client ffmpeg
# Alpine keeps each PostgreSQL version's programs in its own folder; the backups look here first.
ENV PG_BIN_DIR=/usr/libexec/postgresql18
WORKDIR /app
COPY --from=deps /app/node_modules node_modules
COPY package.json ./
COPY --from=build /app/packages/core/package.json packages/core/package.json
COPY --from=build /app/packages/core/dist packages/core/dist
COPY --from=build /app/packages/core/drizzle packages/core/drizzle
COPY --from=build /app/packages/core/assets packages/core/assets
COPY --from=build /app/server/package.json server/package.json
COPY --from=build /app/server/dist server/dist
COPY --from=build /app/web/dist web/dist
# Uploaded files (shared with the bot container through a volume mounted here) and backups.
RUN mkdir -p data/uploads data/backups && chown -R node:node data
USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 CMD wget -qO- http://127.0.0.1:4000/api/health >/dev/null || exit 1
# Database migrations run automatically on start.
CMD ["node", "server/dist/index.js"]
