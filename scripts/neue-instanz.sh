#!/usr/bin/env bash
# Legt eine neue OpenInvoice-Instanz an und startet sie.
#
#   ./scripts/neue-instanz.sh <name> <port> [bind-ip]
#   Beispiel:  ./scripts/neue-instanz.sh kunde-a 3101 10.0.0.5
#
# Braucht nur Docker. Beim allerersten Lauf wird automatisch die
# PostgreSQL-Basis-Migration erzeugt (einmalig, ein paar Minuten).
# Läuft das Skript für einen vorhandenen Namen erneut, wird die Instanz
# nur aktualisiert/neu gestartet – Passwörter und Daten bleiben erhalten.
set -euo pipefail

NAME="${1:-}"; PORT="${2:-}"; BIND_IP="${3:-127.0.0.1}"
if [[ ! "$NAME" =~ ^[a-z0-9][a-z0-9-]*$ ]] || [[ ! "$PORT" =~ ^[0-9]+$ ]]; then
  echo "Aufruf: $0 <name> <port> [bind-ip]" >&2
  echo "  name: nur a-z, 0-9, Bindestrich (z. B. kunde-a)" >&2
  echo "  port: freier Port auf diesem Server (z. B. 3101)" >&2
  echo "  bind-ip: IP, über die der Nginx der OPNsense den Server erreicht (Standard 127.0.0.1)" >&2
  exit 1
fi

cd "$(dirname "$0")/.."
ROOT="$PWD"
DIR="$ROOT/instances/$NAME"
ENVF="$DIR/.env"

# 1) Einmalig: Basis-Migration für PostgreSQL erzeugen (über Docker, kein Node nötig)
if ! ls prisma/migrations-postgres/*/migration.sql >/dev/null 2>&1; then
  echo ">> Erzeuge einmalig die PostgreSQL-Basis-Migration ..."
  docker run --rm --user "$(id -u):$(id -g)" -e HOME=/tmp -e npm_config_cache=/tmp/.npm \
    -v "$ROOT":/app -w /app node:22-bookworm-slim \
    bash -c "npm ci --no-audit --no-fund && bash scripts/make-postgres-baseline.sh"
  echo ">> Fertig. Bitte später 'git add prisma/migrations-postgres && git commit' ausführen."
fi

# 2) Instanz-Konfiguration anlegen (nur beim ersten Mal)
mkdir -p "$DIR/backups" "$DIR/branding"
if [ -f "$ENVF" ]; then
  echo ">> Instanz '$NAME' existiert – bestehende Konfiguration wird weiterverwendet."
else
  cat > "$ENVF" <<ENV
INSTANCE_NAME=$NAME
APP_PORT=$PORT
BIND_IP=$BIND_IP
BACKUP_DIR=$DIR/backups
BRANDING_DIR=$DIR/branding
DB_PASSWORD=$(openssl rand -hex 24)
AUTH_SECRET=$(openssl rand -base64 32)
CRON_SECRET=$(openssl rand -hex 24)
ENV
  chmod 600 "$ENVF"
  echo ">> Konfiguration geschrieben: $ENVF"
fi

# Ältere Instanzen nachrüsten: Branding-Ordner (Logo/Farbe für PDFs)
grep -q '^BRANDING_DIR=' "$ENVF" || echo "BRANDING_DIR=$DIR/branding" >> "$ENVF"

# 3) Bauen und starten
docker compose -f deploy/docker-compose.yml --env-file "$ENVF" up -d --build

# 4) Auf Gesundheit warten
echo ">> Warte auf die Anwendung ..."
URL="http://$BIND_IP:$(grep '^APP_PORT=' "$ENVF" | cut -d= -f2)/api/health"
for i in $(seq 1 60); do
  if curl -fsS "$URL" >/dev/null 2>&1; then
    echo
    echo "OK – Instanz '$NAME' läuft: $URL"
    echo "Nächste Schritte:"
    echo "  1. Im Nginx der OPNsense einen Server-Block mit proxy_pass http://$BIND_IP:$PORT anlegen"
    echo "     (Vorlage: deploy/nginx-opnsense.conf.example)"
    echo "  2. Seite im Browser öffnen und das Admin-Konto anlegen (/setup)"
    echo "Status:  docker compose -f deploy/docker-compose.yml --env-file $ENVF ps"
    echo "Logs:    docker compose -f deploy/docker-compose.yml --env-file $ENVF logs -f app"
    exit 0
  fi
  printf '.'; sleep 3
done
echo
echo "Die Instanz antwortet noch nicht. Logs ansehen:" >&2
echo "  docker compose -f deploy/docker-compose.yml --env-file $ENVF logs app" >&2
exit 1
