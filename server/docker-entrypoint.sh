#!/bin/sh
set -e

cd /app/server

# Automatically configure Prisma for PostgreSQL (Neon/Supabase) when DATABASE_URL starts with postgres
if echo "${DATABASE_URL:-}" | grep -qE '^postgres(ql)?://'; then
  echo "[boot] Configuring Prisma for PostgreSQL..."
  sed -i 's/provider = "sqlite"/provider = "postgresql"/' prisma/schema.prisma
else
  echo "[boot] Using local SQLite fallback (set DATABASE_URL to PostgreSQL for persistent cloud storage)..."
  export DATABASE_URL="${DATABASE_URL:-file:./dev.db}"
fi

npx prisma generate
npx prisma db push --skip-generate
npm run db:seed

exec npm run start
