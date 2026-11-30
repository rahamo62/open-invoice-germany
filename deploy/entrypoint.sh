#!/bin/sh
# Startskript der App im Container: erst Migrationen, dann Next.js.
set -eu

if ! ls prisma/migrations-postgres/*/migration.sql >/dev/null 2>&1; then
  echo "FEHLER: Keine PostgreSQL-Migrationen gefunden (prisma/migrations-postgres)." >&2
  echo "Einmalig 'bash scripts/make-postgres-baseline.sh' ausführen und einchecken." >&2
  exit 1
fi

echo "Wende Datenbank-Migrationen an ..."
npx prisma migrate deploy --config prisma.postgres.config.ts

echo "Starte Anwendung auf Port 3000 ..."
exec npx next start -p 3000
