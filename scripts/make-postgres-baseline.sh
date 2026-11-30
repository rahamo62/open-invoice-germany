#!/usr/bin/env bash
# Erzeugt EINMALIG die Basis-Migration für PostgreSQL aus prisma/schema.postgres.prisma.
# Braucht nur Node + npm (keine laufende Datenbank). Danach die Datei ins Git einchecken.
#   bash scripts/make-postgres-baseline.sh
set -euo pipefail
cd "$(dirname "$0")/.."
DIR="prisma/migrations-postgres/00000000000000_init"
if [ -e "$DIR/migration.sql" ]; then
  echo "Basis-Migration existiert bereits: $DIR/migration.sql" >&2
  exit 1
fi
mkdir -p "$DIR"
DATABASE_URL="postgresql://x:x@localhost:5432/x" npx prisma migrate diff \
  --config prisma.postgres.config.ts \
  --from-empty --to-schema-datamodel prisma/schema.postgres.prisma \
  --script > "$DIR/migration.sql"
echo "Geschrieben: $DIR/migration.sql ($(wc -l < "$DIR/migration.sql") Zeilen)"
echo "Bitte prüfen und mit git add/commit einchecken."
