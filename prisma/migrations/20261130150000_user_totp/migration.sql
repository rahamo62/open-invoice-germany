-- Zwei-Faktor-Anmeldung (TOTP)
ALTER TABLE "User" ADD COLUMN "totpSecret" TEXT;
ALTER TABLE "User" ADD COLUMN "totpEnabledAt" DATETIME;
ALTER TABLE "User" ADD COLUMN "totpLastCounter" INTEGER;
ALTER TABLE "User" ADD COLUMN "recoveryCodes" TEXT;
