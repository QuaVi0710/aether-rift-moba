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

# Pre-generate PostgreSQL Prisma client at BUILD time (cuts Render cold-start from 73s down to ~4s!)
RUN sed -i 's/provider = "sqlite"/provider = "postgresql"/' server/prisma/schema.prisma \
    && cd server && npx prisma generate \
    && cd /app && npm run build -w @moba/client && npm run build -w @moba/admin

COPY server/docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod +x /usr/local/bin/docker-entrypoint.sh

ENV NODE_ENV=production
ENV PORT=2567
EXPOSE 2567

ENTRYPOINT ["/usr/local/bin/docker-entrypoint.sh"]
