#!/usr/bin/env bash
# Aufruf im Projektordner:  bash scripts/run-testset.sh 2>&1 | tee ergebnis2.txt
set -u
OUT=tmp/testset

echo "=== 1) Testsatz erzeugen"
npx tsx scripts/generate-testset.ts "$OUT" || echo "(Erzeugung meldete Probleme, ich prüfe trotzdem weiter)"

echo
echo "=== 2) Schematron-Prüfung aller XML-Dateien"
for f in "$OUT"/*.xml; do
  [ -e "$f" ] || continue
  echo "--- $f"
  npm run --silent validate:erechnung -- "$f" 2>&1 | tail -15
done

echo
echo "=== 3) PDF/A-3-Prüfung der ZUGFeRD-PDFs mit veraPDF (Docker)"
if command -v docker >/dev/null 2>&1; then
  for f in "$OUT"/*-zugferd.pdf; do
    [ -e "$f" ] || continue
    echo "--- $f"
    docker run --rm -v "$PWD/$OUT":/data verapdf/cli:latest --flavour 3b "/data/$(basename "$f")" 2>&1 \
      | grep -E "isCompliant|nonCompliant|compliant=|failedRules|failedChecks|Error" | head -5
  done
else
  echo "Docker nicht gefunden, veraPDF übersprungen."
fi
