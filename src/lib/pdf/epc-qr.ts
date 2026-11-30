/**
 * EPC-QR-Code ("GiroCode", EPC069-12) für SEPA-Überweisungen: Banking-Apps lesen
 * Empfänger, IBAN, Betrag und Verwendungszweck direkt aus dem Code.
 * Gilt nur für EUR-Zahlungen im SEPA-Raum.
 */
import { qrcodegen } from "./vendor/qrcodegen";

export interface EpcInput {
  name: string;
  iban: string;
  bic?: string | null;
  amountCents: number;
  remittance: string;
}

/** Baut den EPC-Nutzdaten-Text; null, wenn kein gültiger Code möglich ist. */
export function buildEpcPayload(input: EpcInput): string | null {
  const iban = input.iban.replace(/\s+/g, "").toUpperCase();
  if (!/^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$/.test(iban)) return null;
  if (!Number.isFinite(input.amountCents) || input.amountCents <= 0 || input.amountCents > 99_999_999_999) return null;
  const clean = (s: string, max: number) => s.replace(/[\r\n]+/g, " ").trim().slice(0, max);
  const name = clean(input.name, 70);
  if (!name) return null;
  const lines = [
    "BCD", // Service-Tag
    "002", // Version (BIC optional)
    "1", // UTF-8
    "SCT", // SEPA Credit Transfer
    clean(input.bic ?? "", 11).replace(/\s+/g, ""),
    name,
    iban,
    `EUR${(input.amountCents / 100).toFixed(2)}`,
    "", // Purpose
    "", // strukturierte Referenz (leer, wir nutzen unstrukturiert)
    clean(input.remittance, 140),
  ];
  return lines.join("\n");
}

/** Liefert die QR-Matrix (true = dunkles Modul) inkl. Fehlerkorrektur M. */
export function qrMatrix(text: string): boolean[][] {
  const qr = qrcodegen.QrCode.encodeText(text, qrcodegen.QrCode.Ecc.MEDIUM);
  const rows: boolean[][] = [];
  for (let y = 0; y < qr.size; y++) {
    const row: boolean[] = [];
    for (let x = 0; x < qr.size; x++) row.push(qr.getModule(x, y));
    rows.push(row);
  }
  return rows;
}

/** Minimal-Schnittstelle von PDFKit, die wir zum Zeichnen brauchen. */
interface RectDrawer {
  rect(x: number, y: number, w: number, h: number): RectDrawer;
  fill(color: string): RectDrawer;
}

/** Zeichnet den QR als Vektor (ohne Ruhezone; die Ruhezone sorgt der Aufrufer per Abstand). */
export function drawQr(doc: RectDrawer, text: string, x: number, y: number, size: number): void {
  const m = qrMatrix(text);
  const cell = size / m.length;
  for (let r = 0; r < m.length; r++) {
    let c = 0;
    while (c < m.length) {
      if (!m[r][c]) { c++; continue; }
      let end = c;
      while (end < m.length && m[r][end]) end++;
      // minimal überlappend, damit keine Haarlinien zwischen den Modulen entstehen
      doc.rect(x + c * cell, y + r * cell, (end - c) * cell + 0.05, cell + 0.05).fill("#000000");
      c = end;
    }
  }
}
