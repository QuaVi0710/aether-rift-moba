#!/bin/sh
set -e

cd /app/server

# Fast boot for Render Free wake-up (~4s): Prisma client is pre-generated at image build time.
# Set RUN_DB_SYNC=true on Render only when you change Prisma schema and want db push + seed on boot.
if [ "${RUN_DB_SYNC:-false}" = "true" ]; then
  echo "[boot] Running Prisma db push + seed..."
  npx prisma db push --skip-generate
  npm run db:seed
fi

exec npm run start
