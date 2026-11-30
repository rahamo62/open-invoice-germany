# syntax=docker/dockerfile:1

FROM node:22-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
# --ignore-scripts: das postinstall-"prisma generate" braucht das Schema, das hier noch nicht kopiert ist
RUN npm ci --ignore-scripts

FROM node:22-bookworm-slim AS build
WORKDIR /app
# Prisma braucht OpenSSL (fehlt im slim-Image)
RUN apt-get update -y && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# PostgreSQL-Client generieren + Production-Build (force-dynamic Seiten -> kein DB-Zugriff im Build)
RUN npx prisma generate --schema=prisma/schema.postgres.prisma \
  && npx next build

FROM node:22-bookworm-slim AS runner
WORKDIR /app
# Prisma braucht OpenSSL (fehlt im slim-Image)
RUN apt-get update -y && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/.next ./.next
COPY --from=build --chown=node:node /app/src/generated ./src/generated
COPY --from=build --chown=node:node /app/public ./public
# Eingebettete Schriften für PDF/A-3 (Rechnungs-PDF) – Lizenz: fonts/LICENSE-Liberation.txt
COPY --from=build --chown=node:node /app/fonts ./fonts
COPY --from=build --chown=node:node /app/prisma ./prisma
COPY --from=build --chown=node:node /app/package.json ./package.json
COPY --from=build --chown=node:node /app/next.config.ts ./next.config.ts
COPY --from=build --chown=node:node /app/tsconfig.json ./tsconfig.json
COPY --from=build --chown=node:node /app/prisma.config.ts ./prisma.config.ts
COPY --from=build --chown=node:node /app/prisma.postgres.config.ts ./prisma.postgres.config.ts
COPY --from=build --chown=node:node /app/deploy/entrypoint.sh ./entrypoint.sh
# Lizenz und Änderungsvermerk (AGPL-3.0), angezeigt unter /lizenz
COPY --from=build --chown=node:node /app/LICENSE /app/NOTICE.md ./
EXPOSE 3000
# Läuft ohne Root-Rechte; Migrationen + Start siehe deploy/entrypoint.sh
# Besitzer wird schon beim COPY gesetzt (--chown). Ein nachträgliches "chown -R" würde
# alle ~600 MB node_modules in eine neue Schicht kopieren: sehr langsam und doppelter Platz.
RUN chmod +x ./entrypoint.sh && chown node:node /app
USER node
CMD ["./entrypoint.sh"]
