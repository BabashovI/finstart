# syntax=docker/dockerfile:1

FROM node:24-bookworm-slim

ENV NODE_ENV=production \
    PORT=3000 \
    HOST=0.0.0.0 \
    DB_PATH=/app/data/finstart.db

WORKDIR /app

# Install production dependencies first so this layer is cached between code changes.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

# Application code and static frontend.
COPY server.js ./
COPY src ./src
COPY public ./public

# SQLite data lives here. A named volume mounted at /app/data inherits this ownership.
RUN mkdir -p /app/data && chown -R node:node /app

USER node
EXPOSE 3000

CMD ["node", "server.js"]
