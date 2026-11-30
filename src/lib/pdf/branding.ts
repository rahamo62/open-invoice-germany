/**
 * Erscheinungsbild der Rechnungs-PDFs (Logo + Akzentfarbe) pro Instanz.
 *
 * Liegt im Branding-Ordner (Standard ./branding, per OIG_BRANDING_DIR änderbar):
 *   branding.json   {"accent": "#AF4C33", "logo": "logo.png"}
 *   logo.png        PNG oder JPG (empfohlen: >= 800 px breit, transparenter Hintergrund)
 * Fehlt etwas, nimmt das PDF neutrale Standardwerte (kein Logo, dunkles Blau).
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

export interface Branding {
  accent: string;
  logoPath: string | null;
}

const DEFAULT_ACCENT = "#1f3a5f";

export function loadBranding(): Branding {
  const dir = process.env.OIG_BRANDING_DIR || path.join(process.cwd(), "branding");
  let accent = DEFAULT_ACCENT;
  let logoPath: string | null = null;
  try {
    const cfgFile = path.join(dir, "branding.json");
    if (existsSync(cfgFile)) {
      const cfg = JSON.parse(readFileSync(cfgFile, "utf8")) as { accent?: unknown; logo?: unknown };
      if (typeof cfg.accent === "string" && /^#[0-9a-fA-F]{6}$/.test(cfg.accent)) accent = cfg.accent;
      if (typeof cfg.logo === "string") {
        const candidate = path.resolve(dir, cfg.logo);
        // nur Dateien innerhalb des Branding-Ordners zulassen
        if (candidate.startsWith(path.resolve(dir) + path.sep) && existsSync(candidate)) logoPath = candidate;
      }
    }
  } catch {
    // defekte Konfiguration: Standard verwenden, PDF-Erzeugung nicht blockieren
  }
  return { accent, logoPath };
}
