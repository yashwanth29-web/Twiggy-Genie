FROM node:22-slim AS builder

WORKDIR /app

# Build dependencies for better-sqlite3 native module
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
RUN npm ci

COPY tsconfig.server.json tsconfig.client.json vite.config.ts ./
COPY src ./src
COPY data/twiggy_genie_v1 ./data/twiggy_genie_v1

RUN npm run build

FROM node:22-slim AS runtime

WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000
ENV DATABASE_PATH=/app/data/twiggy.db

RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && apt-get purge -y python3 make g++ && apt-get autoremove -y && rm -rf /var/lib/apt/lists/*

COPY --from=builder /app/dist ./dist
COPY data/twiggy_genie_v1 ./data/twiggy_genie_v1

EXPOSE 3000

CMD ["node", "dist/server/server/index.js"]
