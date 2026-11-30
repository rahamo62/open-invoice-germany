#!/usr/bin/env bash
# Sicherheits- und Wartungsupdate für OpenInvoice (alle Instanzen auf diesem Server).
#
#   ./scripts/update-abhaengigkeiten.sh                 Pakete aktualisieren, neu bauen, Instanzen neu starten
#   ./scripts/update-abhaengigkeiten.sh --nur-pruefen   nur prüfen und berichten, nichts ändern
#
# Ablauf:
#   1. Frische Datenbanksicherung jeder Instanz (instances/*/backups/vor-update-*.sql.gz)
#   2. Pakete aktualisieren (in einem Node-Container, Node muss auf dem Server nicht installiert sein):
#        - alle Laufzeit-Pakete (inkl. fest gepinntem Next.js/React) auf die neueste
#          Version derselben Hauptversion (scripts/lib/update-specs.mjs)
#        - "npm audit fix" (ohne --force, keine riskanten Sprünge)
#   3. Docker-Image neu bauen, mit --pull (frisches Node/Debian-Basisimage = Betriebssystem-Patches)
#   4. Instanzen neu starten und Gesundheit prüfen
#      -> schlägt das fehl: automatischer Rückfall auf das vorherige Image + alte Paketstände
#   5. Änderungen in Git festhalten (falls Git vorhanden)
#
# Exit-Codes (für Semaphore):
#   0 = alles in Ordnung
#   1 = Fehler (Build/Start fehlgeschlagen, alter Stand wurde wiederhergestellt)
#   2 = Update lief, aber es bleiben Lücken mit Schweregrad "hoch"/"kritisch",
#       die sich nicht automatisch beheben ließen (meist nötiger Hauptversionssprung) -> bitte ansehen
set -euo pipefail

NUR_PRUEFEN=0
[ "${1:-}" = "--nur-pruefen" ] && NUR_PRUEFEN=1

cd "$(dirname "$0")/.."
ROOT="$PWD"
STAMP="$(date +%Y%m%d-%H%M)"
NODE_IMAGE="node:22-bookworm-slim"
SAVE="$ROOT/.update-sicherung"
COMPOSE=(docker compose -f "$ROOT/deploy/docker-compose.yml")

log() { printf '\n=== %s ===\n' "$*"; }
info() { printf '  %s\n' "$*"; }

# npm im Container ausführen (als aktueller Benutzer, damit Dateien nicht root gehören)
npm_run() {
  docker run --rm --user "$(id -u):$(id -g)" -e HOME=/tmp -e npm_config_cache=/tmp/.npm \
    -e npm_config_update_notifier=false -e npm_config_fund=false \
    -v "$ROOT":/app -w /app "$NODE_IMAGE" bash -c "$1"
}

# Zusammenfassung von "npm audit" -> "kritisch=0 hoch=0 mittel=0 niedrig=0"
audit_summary() {
  npm_run 'npm audit --json --omit=dev 2>/dev/null > /tmp/a.json || true
    node -e "
      let v = {};
      try { v = JSON.parse(require(\"fs\").readFileSync(\"/tmp/a.json\",\"utf8\")).metadata.vulnerabilities || {}; } catch {}
      console.log(\"kritisch=\" + (v.critical||0) + \" hoch=\" + (v.high||0) + \" mittel=\" + (v.moderate||0) + \" niedrig=\" + (v.low||0));
    "'
}

next_version() { node_eval 'require("./package.json").dependencies.next'; }
node_eval() { npm_run "node -p '$1'"; }

env_val() { # env_val <datei> <schlüssel> [standard]
  local v
  v="$(grep -E "^$2=" "$1" | tail -1 | cut -d= -f2- | sed -e "s/^['\"]//" -e "s/['\"]$//" || true)"
  printf '%s' "${v:-${3:-}}"
}

# ── Instanzen ermitteln ──────────────────────────────────────────────
mapfile -t ENVS < <(ls "$ROOT"/instances/*/.env 2>/dev/null || true)
if [ "${#ENVS[@]}" -eq 0 ]; then
  echo "Keine Instanzen gefunden (instances/*/.env)." >&2
  exit 1
fi

log "OpenInvoice-Update $(date '+%d.%m.%Y %H:%M') – ${#ENVS[@]} Instanz(en)"
for e in "${ENVS[@]}"; do info "$(env_val "$e" INSTANCE_NAME) (Port $(env_val "$e" APP_PORT))"; done

# ── Bestandsaufnahme ─────────────────────────────────────────────────
log "Prüfung vorher"
AUDIT_VORHER="$(audit_summary)"
NEXT_VORHER="$(next_version)"
info "Sicherheitslücken: $AUDIT_VORHER"
info "Next.js: $NEXT_VORHER"

if [ "$NUR_PRUEFEN" -eq 1 ]; then
  log "Veraltete Pakete (Hauptversionssprünge werden nie automatisch gemacht)"
  npm_run 'npm outdated --omit=dev || true'
  if [[ "$AUDIT_VORHER" =~ kritisch=([0-9]+)\ hoch=([0-9]+) ]] && [ $((BASH_REMATCH[1] + BASH_REMATCH[2])) -gt 0 ]; then
    echo; echo "ACHTUNG: Es gibt Lücken mit Schweregrad hoch/kritisch – Update ausführen." >&2
    exit 2
  fi
  exit 0
fi

# ── 1. Datenbanksicherung ────────────────────────────────────────────
log "1/5 Datenbanksicherung vor dem Update"
for e in "${ENVS[@]}"; do
  name="$(env_val "$e" INSTANCE_NAME)"
  bdir="$(env_val "$e" BACKUP_DIR "$(dirname "$e")/backups")"
  mkdir -p "$bdir"
  f="$bdir/vor-update-$STAMP.sql.gz"
  if "${COMPOSE[@]}" --env-file "$e" exec -T backup sh -c 'set -o pipefail; pg_dump | gzip' > "$f" \
     && [ "$(stat -c %s "$f")" -gt 1000 ]; then
    info "$name: $f ($(du -h "$f" | cut -f1))"
  else
    rm -f "$f"
    echo "FEHLER: Sicherung von '$name' fehlgeschlagen – Update abgebrochen, nichts verändert." >&2
    exit 1
  fi
done

# ── 2. Pakete aktualisieren ──────────────────────────────────────────
log "2/5 Pakete aktualisieren"
mkdir -p "$SAVE"
cp package.json package-lock.json "$SAVE/"

restore_packages() {
  cp "$SAVE/package.json" "$SAVE/package-lock.json" "$ROOT/"
  info "Paketstände zurückgesetzt."
}

NEXT_MAJOR="${NEXT_VORHER//[^0-9.]/}"; NEXT_MAJOR="${NEXT_MAJOR%%.*}"
if ! npm_run "
  set -e
  echo '  Ermittle neueste Versionen (innerhalb der Hauptversion) ...'
  node scripts/lib/update-specs.mjs > /tmp/specs.txt
  EXACT=\$(sed -n 1p /tmp/specs.txt); RANGED=\$(sed -n 2p /tmp/specs.txt)
  npmi() { npm install --ignore-scripts --no-audit \"\$@\" || npx -y npm@11 install --ignore-scripts --no-audit \"\$@\"; }
  if [ -n \"\$EXACT\" ]; then echo '  Installiere (fest gepinnt):' \$EXACT; npmi --save-exact \$EXACT; fi
  if [ -n \"\$RANGED\" ]; then echo '  Installiere:' \$RANGED; npmi \$RANGED; fi
  if [ -z \"\$EXACT\$RANGED\" ]; then echo '  Alle Laufzeit-Pakete sind bereits aktuell.'; fi
  echo '  npm audit fix (nur verträgliche Korrekturen) ...'
  npm audit fix --ignore-scripts --omit=dev || echo '  (audit fix nicht möglich – wird im Ergebnis gemeldet)'
"; then
  restore_packages
  echo "FEHLER beim Aktualisieren der Pakete – alter Stand bleibt aktiv." >&2
  exit 1
fi
NEXT_NACHHER="$(next_version)"
info "Next.js: $NEXT_VORHER -> $NEXT_NACHHER"

# ── 3. Image neu bauen ───────────────────────────────────────────────
log "3/5 Docker-Image neu bauen (mit frischem Basisimage)"
declare -A IMAGES=()
for e in "${ENVS[@]}"; do IMAGES["$(env_val "$e" APP_IMAGE openinvoice-germany:latest)"]="$e"; done

for img in "${!IMAGES[@]}"; do
  if docker image inspect "$img" >/dev/null 2>&1; then
    docker tag "$img" "${img%:*}:vor-update"
    info "Bisheriges Image gesichert als ${img%:*}:vor-update"
  fi
done

rollback_images() {
  local img
  for img in "${!IMAGES[@]}"; do
    if docker image inspect "${img%:*}:vor-update" >/dev/null 2>&1; then
      docker tag "${img%:*}:vor-update" "$img" && info "Image $img auf vorherigen Stand zurückgesetzt."
    fi
  done
  return 0
}

for img in "${!IMAGES[@]}"; do
  if ! "${COMPOSE[@]}" --env-file "${IMAGES[$img]}" build --pull app; then
    restore_packages
    rollback_images
    echo "FEHLER: Build fehlgeschlagen – laufende Instanzen sind unverändert." >&2
    exit 1
  fi
done

# ── 4. Instanzen neu starten und prüfen ──────────────────────────────
log "4/5 Instanzen neu starten"
wait_healthy() { # wait_healthy <env-datei>
  local url="http://$(env_val "$1" BIND_IP 127.0.0.1):$(env_val "$1" APP_PORT)/api/health"
  for _ in $(seq 1 60); do
    curl -fsS "$url" >/dev/null 2>&1 && return 0
    sleep 3
  done
  return 1
}

FEHLER=0
for e in "${ENVS[@]}"; do
  name="$(env_val "$e" INSTANCE_NAME)"
  "${COMPOSE[@]}" --env-file "$e" up -d --no-build
  if wait_healthy "$e"; then info "$name: läuft"; else info "$name: antwortet NICHT"; FEHLER=1; fi
done

if [ "$FEHLER" -eq 1 ]; then
  log "Rückfall auf den vorherigen Stand"
  rollback_images
  restore_packages
  for e in "${ENVS[@]}"; do
    "${COMPOSE[@]}" --env-file "$e" up -d --no-build
    wait_healthy "$e" && info "$(env_val "$e" INSTANCE_NAME): wieder auf altem Stand" \
      || info "$(env_val "$e" INSTANCE_NAME): ACHTUNG, antwortet auch mit altem Stand nicht!"
  done
  echo "FEHLER: Neue Version startete nicht sauber. Logs: docker compose -f deploy/docker-compose.yml --env-file <instanz>/.env logs app" >&2
  exit 1
fi

# ── 5. Abschluss ─────────────────────────────────────────────────────
log "5/5 Abschluss"
if [ -d .git ] && ! git diff --quiet -- package.json package-lock.json; then
  git add package.json package-lock.json
  git -c user.name="${GIT_AUTHOR_NAME:-Update-Skript}" -c user.email="${GIT_AUTHOR_EMAIL:-update@localhost}" \
    commit -q -m "Abhängigkeiten aktualisiert ($STAMP, Next.js $NEXT_NACHHER)" && info "In Git festgehalten."
fi
docker image prune -f >/dev/null && info "Alte, unbenutzte Image-Schichten aufgeräumt."
find "$ROOT"/instances/*/backups -name 'vor-update-*.sql.gz' -mtime +60 -delete 2>/dev/null || true

AUDIT_NACHHER="$(audit_summary)"
log "Ergebnis"
info "Sicherheitslücken vorher:  $AUDIT_VORHER"
info "Sicherheitslücken nachher: $AUDIT_NACHHER"
info "Next.js: $NEXT_VORHER -> $NEXT_NACHHER"
echo
echo "Hinweis: Hauptversionssprünge (z. B. Next.js ${NEXT_MAJOR} -> $((NEXT_MAJOR + 1))) macht das Skript bewusst nicht."
npm_run 'npm outdated --omit=dev || true'

if [[ "$AUDIT_NACHHER" =~ kritisch=([0-9]+)\ hoch=([0-9]+) ]] && [ $((BASH_REMATCH[1] + BASH_REMATCH[2])) -gt 0 ]; then
  echo; echo "ACHTUNG: Es bleiben Lücken mit Schweregrad hoch/kritisch ohne automatischen Fix – bitte ansehen." >&2
  exit 2
fi
echo; echo "Fertig – alles aktuell."
