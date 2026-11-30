/**
 * Erscheinungsbild der Oberfläche und Anbieter-/Lizenzangaben (je Instanz per .env).
 *
 *   APP_ACCENT=#e8590c                 Akzentfarbe (Standard: Farbe aus branding.json, sonst Orange)
 *   PROVIDER_NAME=Hagendorn IT         Betreiber, erscheint in der Fußzeile
 *   PROVIDER_TAGLINE=IT Business Partner (leer = kein Zusatz)
 *   PROVIDER_URL=https://www.hagendorn.de
 *   PROVIDER_EMAIL=support@hagendorn.de
 *   SOURCE_URL=https://git.example.de/hagendorn/openinvoice   Quellcode (AGPL-3.0 § 13)
 */
import { existsSync } from "node:fs";
import { loadBranding } from "@/lib/pdf/branding";

const HEX = /^#[0-9a-fA-F]{6}$/;
const DEFAULT_ACCENT = "#e8590c";
const PDF_DEFAULT_ACCENT = "#1f3a5f";

export interface AppBranding {
  accent: string;
  hasLogo: boolean;
  providerName: string;
  providerTagline: string | null;
  providerUrl: string | null;
  providerEmail: string | null;
  sourceUrl: string | null;
}

export function getAppBranding(): AppBranding {
  const env = process.env;
  const pdf = loadBranding();
  const accent = env.APP_ACCENT && HEX.test(env.APP_ACCENT.trim())
    ? env.APP_ACCENT.trim()
    : pdf.accent !== PDF_DEFAULT_ACCENT
      ? pdf.accent
      : DEFAULT_ACCENT;
  return {
    accent,
    hasLogo: Boolean(pdf.logoPath && existsSync(pdf.logoPath)),
    providerName: env.PROVIDER_NAME?.trim() || "Hagendorn IT",
    providerTagline: env.PROVIDER_TAGLINE === undefined ? "IT Business Partner" : env.PROVIDER_TAGLINE.trim() || null,
    providerUrl: env.PROVIDER_URL?.trim() || "https://www.hagendorn.de",
    providerEmail: env.PROVIDER_EMAIL?.trim() || "support@hagendorn.de",
    sourceUrl: env.SOURCE_URL?.trim() || null,
  };
}
