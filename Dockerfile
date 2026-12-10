# syntax=docker/dockerfile:1

# Build the Vite app, then ship the Hono API and the static bundle together.
FROM node:26-bookworm-slim AS build
WORKDIR /app

COPY package.json package-lock.json ./
COPY web/package.json web/package.json
COPY server/package.json server/package.json
RUN npm ci

COPY . .
RUN npm run build --workspace=web
RUN npm prune --omit=dev

FROM node:26-bookworm-slim AS runtime
WORKDIR /app

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=8787 \
    STATIC_DIR=/app/web/dist

COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/server ./server
COPY --from=build /app/web/dist ./web/dist

USER node
EXPOSE 8787

CMD ["node", "server/src/index.ts"]
