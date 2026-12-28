FROM node:22-slim

RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Install workspace dependencies cleanly
COPY package.json package-lock.json* ./
COPY shared/package.json ./shared/
COPY server/package.json ./server/
COPY client/package.json ./client/
COPY admin/package.json ./admin/
RUN npm ci || npm install

# Copy source & build Client + Admin static bundles
COPY tsconfig.base.json ./
COPY shared ./shared
COPY server ./server
COPY client ./client
COPY admin ./admin

RUN npm run build -w @moba/client && npm run build -w @moba/admin

# Switch Prisma provider to PostgreSQL automatically at runtime when DATABASE_URL is postgres
COPY server/docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod +x /usr/local/bin/docker-entrypoint.sh

ENV NODE_ENV=production
ENV PORT=2567
EXPOSE 2567

ENTRYPOINT ["/usr/local/bin/docker-entrypoint.sh"]
