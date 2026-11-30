// Prisma-Konfiguration für PostgreSQL (Docker/Produktion).
// Eigener Migrationsordner, getrennt von den SQLite-Migrationen (Dev/Solo).
//   npx prisma migrate deploy --config prisma.postgres.config.ts
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.postgres.prisma",
  migrations: {
    path: "prisma/migrations-postgres",
  },
  engine: "classic",
  datasource: {
    url: process.env.DATABASE_URL ?? "",
  },
});
