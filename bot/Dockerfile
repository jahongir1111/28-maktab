# 28-MAKTAB Telegram bots (admin, teacher, student, parent) — production image, separate from the
# website. Uses the same PostgreSQL database and the same uploads volume as the website.
# Build from the PROJECT ROOT (it needs packages/core):
#   docker build -f bot/Dockerfile -t maktab28-bot .

# ---------- 1) Build (core → bot) ----------
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json tsconfig.node.json ./
COPY packages/core/package.json packages/core/
COPY bot/package.json bot/
RUN npm ci --no-audit --no-fund
COPY packages/core packages/core
COPY bot bot
RUN npm run build:bot

# ---------- 2) Production dependencies of the bot (and the shared core) only ----------
FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/core/package.json packages/core/
COPY bot/package.json bot/
RUN npm ci --omit=dev --workspace=bot --no-audit --no-fund

# ---------- 3) Runtime ----------
FROM node:22-alpine
ENV NODE_ENV=production BOT_HOST=0.0.0.0 BOT_PORT=4100
WORKDIR /app
COPY --from=deps /app/node_modules node_modules
COPY package.json ./
COPY --from=build /app/packages/core/package.json packages/core/package.json
COPY --from=build /app/packages/core/dist packages/core/dist
COPY --from=build /app/packages/core/drizzle packages/core/drizzle
COPY --from=build /app/packages/core/assets packages/core/assets
COPY --from=build /app/bot/package.json bot/package.json
COPY --from=build /app/bot/dist bot/dist
COPY --from=build /app/bot/assets bot/assets
RUN mkdir -p data/uploads && chown -R node:node data
USER node
# /health always; /api/telegram/webhook/<role> in webhook mode (the reverse proxy routes it here).
EXPOSE 4100
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 CMD wget -qO- http://127.0.0.1:4100/health >/dev/null || exit 1
CMD ["node", "bot/dist/index.js"]
