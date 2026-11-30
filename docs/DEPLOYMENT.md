# Betrieb mit Docker (eine Instanz pro Kunde)

Jede Instanz ist ein eigener Compose-Stack aus **App**, **PostgreSQL** und
**Backup-Container**. Nach außen gibt es genau **einen Port**; TLS macht der
Nginx der OPNsense.

```
Browser ──https──> OPNsense/Nginx ──http──> BIND_IP:PORT (app) ──intern──> db
```

## Neue Instanz anlegen – ein Befehl

```bash
./scripts/neue-instanz.sh kunde-a 3101 10.0.0.5
#                         name    port  IP des Docker-Hosts (für den Nginx)
```

Das Skript erzeugt beim ersten Lauf automatisch die Datenbank-Basis-Migration
(nur Docker nötig), legt `instances/<name>/.env` mit zufälligen Passwörtern an,
baut und startet die Instanz und wartet, bis sie antwortet. Mehrfach ausführen
ist unkritisch (Daten und Passwörter bleiben). Weitere Kunden: gleicher Befehl
mit anderem Namen und Port.

Danach:
1. Nginx auf der OPNsense: Vorlage `deploy/nginx-opnsense.conf.example`
   (Domain, Zertifikat, `proxy_pass http://IP:PORT`).
2. Seite aufrufen, Admin-Konto anlegen (`/setup`).

## Alltag

```bash
E=instances/kunde-a/.env
docker compose -f deploy/docker-compose.yml --env-file $E ps
docker compose -f deploy/docker-compose.yml --env-file $E logs -f app
git pull && ./scripts/neue-instanz.sh kunde-a 3101 10.0.0.5     # Update
```

## Sicherung

Täglich `openinvoice-JJJJMMTT-HHMM.sql.gz` in `instances/<name>/backups`, 14 Tage
Aufbewahrung. Diesen Ordner zusätzlich extern sichern (GoBD: 8–10 Jahre).

Wiederherstellen:

```bash
gunzip -c instances/kunde-a/backups/openinvoice-XXXX.sql.gz | \
  docker compose -f deploy/docker-compose.yml --env-file instances/kunde-a/.env exec -T db psql -U oig openinvoice
```

## Schemaänderungen (Entwickler)

`DATABASE_URL=… npx prisma migrate dev --config prisma.postgres.config.ts`, Migration
einchecken. Der Container wendet sie beim Start per `migrate deploy` an, ohne Daten zu löschen.

## E-Mail-Versand der Rechnungen

Festgeschriebene Belege lassen sich über den Button **„Per E-Mail senden“** verschicken.
Anhang ist die ZUGFeRD-PDF (bei Kunden mit Leitweg-ID: XRechnung-XML), jede Mail geht
zusätzlich als Bcc an `MAIL_COPY_TO` (Standard: Absenderadresse). Der Versand wird im
Änderungsprotokoll vermerkt, der Status wechselt auf „Versendet“.

Einrichtung in `instances/<name>/.env` (danach Instanz neu starten):

```
SMTP_HOST=mail.example.de
SMTP_PORT=465
SMTP_SECURITY=ssl
SMTP_USER=rechnung@example.de
SMTP_PASSWORD='passwort-in-einfachen-anfuehrungszeichen'
SMTP_FROM=rechnung@example.de
MAIL_COPY_TO=rechnung@example.de
```

Ohne `SMTP_HOST`/`SMTP_FROM` ist der Button ausgegraut.

## Sicherheitsupdates (Pakete + Basisimage)

`scripts/update-abhaengigkeiten.sh` aktualisiert Next.js (innerhalb der Hauptversion) und
alle übrigen Pakete, baut das Image mit frischem Basisimage neu und startet alle Instanzen
neu. Vorher wird jede Datenbank gesichert (`backups/vor-update-*.sql.gz`); startet die neue
Version nicht sauber, wird automatisch der alte Stand wiederhergestellt.

```
./scripts/update-abhaengigkeiten.sh --nur-pruefen   # nur berichten
./scripts/update-abhaengigkeiten.sh                 # Update ausführen
```

Für Semaphore: `deploy/semaphore/openinvoice-update.yml` (z. B. monatlich als Zeitplan,
zusätzlich wöchentlich mit `oig_mode: "--nur-pruefen"`).

## Zwei-Faktor-Anmeldung (2FA)

Unter **Einstellungen → Sicherheit / 2FA** richtet jeder Benutzer TOTP mit einer
Authenticator-App seiner Wahl ein (QR-Code scannen, Code bestätigen) und bekommt
8 einmalige Wiederherstellungscodes. Mit `REQUIRE_2FA=true` in der `.env` ist 2FA
Pflicht: Ohne bestätigten Code ist nach dem Login nur die Einrichtungsseite erreichbar.

Login-Bremse: 5 Fehlversuche je Konto bzw. 10 je IP in 15 Minuten, 5 falsche Codes
je Konto in 15 Minuten. Fehlversuche stehen im Log der App (`docker compose ... logs app`).

Notfall (Handy und Wiederherstellungscodes weg) – 2FA für ein Konto abschalten:

```
docker compose -f deploy/docker-compose.yml --env-file instances/<name>/.env exec db \
  psql -U oig -d openinvoice -c "UPDATE \"User\" SET \"totpSecret\"=NULL, \"totpEnabledAt\"=NULL, \"totpLastCounter\"=NULL, \"recoveryCodes\"=NULL WHERE email='kunde@example.de';"
```
