/**
 * Erzeugt ein PDF einer Rechnung ("sonstige Rechnung" i.S.d. § 14 UStG).
 * Layout: Logo links oben, Absender rechts, Empfängerblock, Meta-Zeile, Positionstabelle,
 * Summenbox, Zahlungshinweis mit EPC-QR (GiroCode) und Fußzeile mit Pflichtangaben.
 * Logo und Akzentfarbe kommen aus dem Branding-Ordner (siehe branding.ts).
 * Layout enthält alle Pflichtangaben; für B2B-E-Rechnungen ist zusätzlich der
 * XRechnung-/ZUGFeRD-Export maßgeblich (XML ist führend).
 *
 * Das PDF wird als PDF/A-3b erzeugt (PDFKit `subset: "PDF/A-3b"`): eingebettete
 * Schrift (Liberation Sans, Ordner `fonts/`), sRGB-Output-Intent und XMP-Metadaten.
 * Mit `options.facturXml` wird zusätzlich die Factur-X/ZUGFeRD-XML als Anhang
 * (AFRelationship "Alternative") samt Factur-X-XMP-Erweiterung eingebettet.
 */
import { existsSync } from "node:fs";
import path from "node:path";
import PDFDocument from "pdfkit";
import { formatCents } from "@/lib/money";
import { loadBranding } from "@/lib/pdf/branding";
import { buildEpcPayload, drawQr } from "@/lib/pdf/epc-qr";
import { FACTURX_FILENAME, buildFacturXXmp } from "@/lib/einvoice/facturx-xmp";
import type { EInvoiceData } from "@/lib/einvoice/types";

export interface RenderPdfOptions {
  /** Factur-X/ZUGFeRD-XML (CII, Profil EN 16931). Wenn gesetzt, entsteht ein ZUGFeRD-Hybrid-PDF. */
  facturXml?: string;
}

// PDFKit-Funktionen, die @types/pdfkit nicht (vollständig) abbildet.
interface PdfKitPdfaExtras {
  appendXML(xml: string, newline?: boolean): void;
  file(
    src: Buffer,
    options: {
      name: string;
      type: string;
      description: string;
      relationship: "Alternative" | "Data" | "Source" | "Supplement" | "Unspecified";
      creationDate: Date;
      modifiedDate: Date;
    },
  ): unknown;
}

const FONT_BODY = "Body";
const FONT_BOLD = "Body-Bold";
const FONT_ITALIC = "Body-Italic";

/** PDF/A verlangt eingebettete Schriften; Pfad per OIG_FONT_DIR überschreibbar (Standard: ./fonts). */
function fontFile(file: string): string {
  const dir = process.env.OIG_FONT_DIR || path.join(process.cwd(), "fonts");
  const full = path.join(dir, file);
  if (!existsSync(full)) {
    throw new Error(
      `Schriftdatei nicht gefunden: ${full}. PDF/A-3 braucht eingebettete Schriften (Ordner "fonts/" im Projekt oder OIG_FONT_DIR setzen).`,
    );
  }
  return full;
}

/** Entfernt Zeichen, die das (nicht escapte) XMP von PDFKit zerstören würden. */
function xmpSafe(text: string): string {
  return text.replace(/[&<>"\u0000-\u001f]/g, " ").trim();
}

const TYPE_TITLE: Record<string, string> = {
  INVOICE: "Rechnung",
  CREDIT_NOTE: "Gutschrift / Storno",
  CORRECTION: "Korrekturrechnung",
  ANGEBOT: "Angebot",
  AUFTRAGSBESTAETIGUNG: "Auftragsbestätigung",
  PROFORMA: "Proforma-Rechnung",
};

const DATE_LABEL: Record<string, string> = {
  INVOICE: "Rechnungsdatum",
  CREDIT_NOTE: "Gutschriftdatum",
  CORRECTION: "Rechnungsdatum",
  ANGEBOT: "Angebotsdatum",
  AUFTRAGSBESTAETIGUNG: "Datum",
  PROFORMA: "Datum",
};

const UNIT_LABEL: Record<string, string> = {
  C62: "Stk.",
  H87: "Stk.",
  HUR: "Std.",
  DAY: "Tg.",
  MON: "Mon.",
  KGM: "kg",
  MTR: "m",
  LTR: "l",
  LS: "psch.",
  XPP: "Stk.",
};

const COUNTRY_NAME: Record<string, string> = {
  DE: "Deutschland",
  AT: "Österreich",
  CH: "Schweiz",
  NL: "Niederlande",
  BE: "Belgien",
  FR: "Frankreich",
  IT: "Italien",
  ES: "Spanien",
  PL: "Polen",
  CZ: "Tschechien",
  DK: "Dänemark",
  LU: "Luxemburg",
};

function deDate(date: Date | null | undefined): string {
  if (!date) return "—";
  return new Intl.DateTimeFormat("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" }).format(date);
}

function qty(milli: number): string {
  return new Intl.NumberFormat("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 3 }).format(milli / 1000);
}

function formatIban(iban: string): string {
  return iban.replace(/\s+/g, "").replace(/(.{4})/g, "$1 ").trim();
}

/**
 * Straße + Adresszusatz zu Zeilen. Steht in Zeile 2 nur eine Hausnummer ("38", "12a", "4-6"),
 * wird sie an die Straße gehängt, damit "Lohrtalweg" / "38" nicht auf zwei Zeilen zerfällt.
 */
function streetLines(p: { addressLine1: string; addressLine2?: string | null }): string[] {
  const l2 = p.addressLine2?.trim();
  if (!l2) return [p.addressLine1];
  if (/^\d+\s?[a-zA-Z]?(\s?[-–/]\s?\d+\s?[a-zA-Z]?)?$/.test(l2)) return [`${p.addressLine1} ${l2}`];
  return [p.addressLine1, l2];
}

function taxColumnLabel(category: string, rate: number): string {
  switch (category) {
    case "AE":
      return "0% (RC)";
    case "K":
      return "0% (igL)";
    case "G":
      return "0% (Ausfuhr)";
    case "E":
      return "steuerfrei";
    case "O":
      return "n. steuerbar";
    default:
      return `${rate}% USt`;
  }
}

// Seitengeometrie (A4, Punkte)
const LEFT = 36;
const RIGHT = 559;
const CONTENT_BOTTOM = 735; // darunter beginnt die Fußzeile
const FOOTER_TOP = 756;
const GRAY_CELL = "#e6e6e6";
const INK = "#1a1a1a";

export function renderInvoicePdf(data: EInvoiceData, options: RenderPdfOptions = {}): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const brand = loadBranding();
    const accent = brand.accent;
    const docOptions = {
      size: "A4",
      margin: 36,
      bufferPages: true, // für "Seite x / y" in der Fußzeile
      pdfVersion: "1.7", // PDF/A-3 basiert auf PDF 1.7 (bei 1.3 schreibt PDFKit keine XMP-Metadaten)
      subset: "PDF/A-3b",
      info: {
        Title: xmpSafe(`${TYPE_TITLE[data.type] ?? "Rechnung"} ${data.number}`),
        Creator: "OpenInvoice Germany",
      },
    } as ConstructorParameters<typeof PDFDocument>[0];
    const doc = new PDFDocument(docOptions);
    // Eingebettete Schriften statt der Standard-Schrift Helvetica (die PDF/A nicht einbettet).
    doc.registerFont(FONT_BODY, fontFile("LiberationSans-Regular.ttf"));
    doc.registerFont(FONT_BOLD, fontFile("LiberationSans-Bold.ttf"));
    doc.registerFont(FONT_ITALIC, fontFile("LiberationSans-Italic.ttf"));
    doc.font(FONT_BODY);
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    try {
      const cur = data.currency;
      const width = RIGHT - LEFT;
      const s = data.seller;
      const isCreditLike = data.type === "CREDIT_NOTE";

      // ── Kopf: Logo links, Absenderadresse rechts, feine Linie ──────────────
      if (brand.logoPath) {
        try {
          doc.image(brand.logoPath, LEFT, 30, { fit: [220, 58] });
        } catch {
          // unlesbares Logo: Firmenname als Text statt Abbruch
          doc.font(FONT_BOLD).fontSize(16).fillColor(accent).text(s.name, LEFT, 40, { width: 260, lineBreak: false });
        }
      } else {
        doc.font(FONT_BOLD).fontSize(16).fillColor(accent).text(s.name, LEFT, 40, { width: 260, lineBreak: false });
      }
      doc.font(FONT_BODY).fontSize(9).fillColor(INK);
      const addrLines = [
        s.name,
        s.ownerName ? `Inh. ${s.ownerName}` : null,
        ...streetLines(s),
        `${s.postalCode} ${s.city}`,
        COUNTRY_NAME[s.countryCode] ?? s.countryCode,
      ].filter((v): v is string => !!v);
      let ay = 30;
      for (const line of addrLines) {
        doc.text(line, 330, ay, { width: RIGHT - 330, align: "right", lineBreak: false });
        ay += 12;
      }
      doc.moveTo(LEFT, 100).lineTo(RIGHT, 100).lineWidth(0.5).strokeColor("#dddddd").stroke();

      // ── Empfängerblock ─────────────────────────────────────────────────────
      doc.font(FONT_BODY).fontSize(10).fillColor(INK);
      const b = data.buyer;
      const buyerLines = [
        b.name,
        b.contactName ?? null,
        ...streetLines(b),
        `${b.postalCode} ${b.city}`,
        COUNTRY_NAME[b.countryCode] ?? b.countryCode,
      ].filter((v): v is string => !!v);
      let by = 140;
      for (const line of buyerLines) {
        doc.text(line, 330, by, { width: RIGHT - 330, lineBreak: false });
        by += 13;
      }

      // ── Titel ──────────────────────────────────────────────────────────────
      doc
        .font(FONT_BODY)
        .fontSize(20)
        .fillColor(accent)
        .text(`${TYPE_TITLE[data.type] ?? "Rechnung"} ${data.number}`, LEFT, 232, { width, lineBreak: false });

      // ── Meta-Zeile (bis zu 5 Spalten) ──────────────────────────────────────
      const dueLabel = data.type === "ANGEBOT" ? "Gültig bis" : "Fälligkeitsdatum";
      const meta: Array<[string, string]> = [[DATE_LABEL[data.type] ?? "Datum", deDate(data.issueDate)]];
      if (data.dueDate) meta.push([dueLabel, deDate(data.dueDate)]);
      if (data.deliveryDate) meta.push(["Lieferdatum", deDate(data.deliveryDate)]);
      if (isCreditLike && data.precedingInvoiceNumber) meta.push(["Bezug auf", data.precedingInvoiceNumber]);
      if (data.buyerReference && data.buyerReference !== data.number) meta.push(["Referenz", data.buyerReference]);
      if (b.vatId) meta.push(["USt-IdNr. Kunde", b.vatId]);
      const metaShown = meta.slice(0, 5);
      const colW = width / metaShown.length;
      metaShown.forEach(([label, value], i) => {
        doc.font(FONT_BOLD).fontSize(8.5).fillColor(accent).text(label, LEFT + i * colW, 266, { width: colW - 6, lineBreak: false });
        doc.font(FONT_BODY).fontSize(9).fillColor(INK).text(value, LEFT + i * colW, 279, { width: colW - 6, lineBreak: false });
      });

      // ── Positionstabelle ───────────────────────────────────────────────────
      const colDesc = 232;
      const colQty = 74;
      const colUnit = 78;
      const colTax = 62;
      const colAmt = width - colDesc - colQty - colUnit - colTax;
      const xQty = LEFT + colDesc;
      const xUnit = xQty + colQty;
      const xTax = xUnit + colUnit;
      const xAmt = xTax + colTax;
      const pad = 5;

      const drawTableHeader = (top: number): number => {
        const h = 17;
        doc.lineWidth(0.6).strokeColor("#333333");
        doc.rect(LEFT, top, width, h).stroke();
        for (const x of [xQty, xUnit, xTax, xAmt]) doc.moveTo(x, top).lineTo(x, top + h).stroke();
        doc.font(FONT_BOLD).fontSize(8.5).fillColor(accent);
        doc.text("BESCHREIBUNG", LEFT + pad, top + 5, { width: colDesc - 2 * pad, lineBreak: false });
        doc.text("MENGE", xQty, top + 5, { width: colQty - pad, align: "right", lineBreak: false });
        doc.text("EINZELPREIS", xUnit, top + 5, { width: colUnit - pad, align: "right", lineBreak: false });
        doc.text("STEUERN", xTax + 4, top + 5, { width: colTax - 4, lineBreak: false });
        doc.text("BETRAG", xAmt, top + 5, { width: colAmt - pad, align: "right", lineBreak: false });
        return top + h;
      };

      let y = drawTableHeader(310);
      doc.font(FONT_BODY).fontSize(9).fillColor(INK);
      for (const line of data.lines) {
        const textH = doc.heightOfString(line.description, { width: colDesc - 2 * pad });
        const rowH = Math.max(18, textH + 10);
        if (y + rowH > CONTENT_BOTTOM) {
          doc.addPage();
          y = drawTableHeader(60);
          doc.font(FONT_BODY).fontSize(9).fillColor(INK);
        }
        // Betrag-Spalte grau hinterlegt, Rahmen links/rechts/Spaltenlinien
        doc.rect(xAmt, y, colAmt, rowH).fill(GRAY_CELL);
        doc.lineWidth(0.6).strokeColor("#333333");
        for (const x of [LEFT, xQty, xUnit, xTax, xAmt, RIGHT]) doc.moveTo(x, y).lineTo(x, y + rowH).stroke();
        doc.moveTo(LEFT, y + rowH).lineTo(RIGHT, y + rowH).stroke();
        doc.fillColor(INK).font(FONT_BODY).fontSize(9);
        doc.text(line.description, LEFT + pad, y + 5, { width: colDesc - 2 * pad });
        doc.text(`${qty(line.quantityMilli)} ${UNIT_LABEL[line.unit] ?? line.unit}`, xQty, y + 5, { width: colQty - pad, align: "right", lineBreak: false });
        doc.text(formatCents(line.unitNetPriceCents, cur), xUnit, y + 5, { width: colUnit - pad, align: "right", lineBreak: false });
        doc.text(taxColumnLabel(line.taxCategory, line.taxRate), xTax + 4, y + 5, { width: colTax - 4, lineBreak: false });
        doc.text(formatCents(line.lineNetCents, cur), xAmt, y + 5, { width: colAmt - pad, align: "right", lineBreak: false });
        y += rowH;
      }

      // ── Unterer Block: links Zahlung + QR, rechts Summenbox ────────────────
      const qrPayload =
        data.type === "INVOICE" && cur === "EUR" && data.iban
          ? buildEpcPayload({
              name: s.name,
              iban: data.iban,
              bic: data.bic,
              amountCents: data.payableCents,
              remittance: `Rechnung ${data.number}`,
            })
          : null;
      const leftW = 285;
      const boxW = 230;
      const boxX = RIGHT - boxW;
      const rows: Array<{ label: string; value: string; kind: "net" | "tax" | "total" | "plain" }> = [
        { label: "Nettobetrag", value: formatCents(data.netTotalCents, cur), kind: "net" },
      ];
      for (const t of data.taxSubtotals) {
        if (t.taxCents !== 0 || t.taxCategory === "S") {
          rows.push({ label: `USt ${t.taxRate}%`, value: formatCents(t.taxCents, cur), kind: "tax" });
        }
      }
      if (data.paidCents && data.paidCents > 0) {
        rows.push({ label: "Gesamt", value: formatCents(data.grossTotalCents, cur), kind: "plain" });
        rows.push({ label: "Bereits bezahlt", value: formatCents(-data.paidCents, cur), kind: "plain" });
        rows.push({ label: "Zu zahlen", value: formatCents(data.payableCents, cur), kind: "total" });
      } else {
        rows.push({ label: "Gesamt", value: formatCents(data.grossTotalCents, cur), kind: "total" });
      }
      const rowStep = 19;
      const boxH = rows.length * rowStep;
      const leftNeeded = 70 + (qrPayload ? 100 : 0);
      if (y + 14 + Math.max(boxH, leftNeeded) > CONTENT_BOTTOM) {
        doc.addPage();
        y = 60;
      }
      const blockTop = y + 14;

      // Summenbox rechts
      let ry = blockTop;
      for (const r of rows) {
        doc.lineWidth(0.6).strokeColor("#333333");
        if (r.kind === "total") {
          doc.rect(boxX, ry, boxW, rowStep).fill(accent);
          doc.fillColor("#ffffff").font(FONT_BOLD).fontSize(9.5);
        } else if (r.kind === "tax") {
          doc.rect(boxX + boxW * 0.52, ry, boxW * 0.48, rowStep).fill(GRAY_CELL);
          doc.fillColor(INK).font(FONT_BODY).fontSize(9.5);
        } else {
          doc.fillColor(r.kind === "net" ? accent : INK).font(r.kind === "net" ? FONT_BOLD : FONT_BODY).fontSize(9.5);
        }
        doc.rect(boxX, ry, boxW, rowStep).stroke();
        if (r.kind === "tax") doc.moveTo(boxX + boxW * 0.52, ry).lineTo(boxX + boxW * 0.52, ry + rowStep).stroke();
        doc.text(r.label, boxX + pad, ry + 5.5, { width: boxW * 0.5, lineBreak: false });
        doc.text(r.value, boxX + boxW * 0.5, ry + 5.5, { width: boxW * 0.5 - pad, align: "right", lineBreak: false });
        ry += rowStep;
      }

      // Zahlungshinweise links
      let ly = blockTop;
      doc.fillColor(INK).font(FONT_BODY).fontSize(9);
      if (data.paymentTerms) {
        doc.text(`Zahlungsbedingungen: ${data.paymentTerms}`, LEFT, ly, { width: leftW });
        ly = doc.y + 10;
      }
      if (data.iban && data.type === "INVOICE") {
        doc.font(FONT_BODY).text("Zahlungsmitteilung: ", LEFT, ly, { width: leftW, continued: true });
        doc.font(FONT_BOLD).text(data.number);
        doc.font(FONT_BODY).text("Bitte überweisen Sie auf: ", LEFT, doc.y + 1, { width: leftW, continued: true });
        doc.font(FONT_BOLD).text(formatIban(data.iban));
        const bankBic = [data.bankName, data.bic ? `BIC ${data.bic}` : null].filter(Boolean).join(" · ");
        if (bankBic) doc.font(FONT_BODY).fillColor("#555555").fontSize(8.5).text(bankBic, LEFT, doc.y + 1, { width: leftW });
        doc.fillColor(INK).fontSize(9);
        ly = doc.y + 10;
      }
      if (qrPayload) {
        const qrSize = 78;
        drawQr(doc, qrPayload, LEFT, ly, qrSize);
        doc
          .font(FONT_ITALIC)
          .fontSize(8.5)
          .fillColor("#555555")
          .text("Scannen Sie diesen QR-Code mit Ihrer Banking-App, um die Überweisung vorauszufüllen.", LEFT + qrSize + 12, ly + 8, { width: leftW - qrSize - 12 });
        doc.fillColor(INK);
        ly += qrSize + 6;
      }

      // Anmerkungen über die volle Breite
      let afterY = Math.max(ry, ly) + 8;
      if (data.notes) {
        doc.font(FONT_BODY).fontSize(9).fillColor("#333333");
        const nh = doc.heightOfString(data.notes, { width });
        if (afterY + nh > CONTENT_BOTTOM) {
          doc.addPage();
          afterY = 60;
        }
        doc.text(data.notes, LEFT, afterY, { width });
      }

      // ── Fußzeile auf jeder Seite ───────────────────────────────────────────
      const range = doc.bufferedPageRange();
      const addrOne = `${s.name}${s.ownerName ? `, Inh. ${s.ownerName}` : ""} · ${streetLines(s).join(", ")}, ${s.postalCode} ${s.city}`;
      const taxLine = [s.taxNumber ? `Steuernr.: ${s.taxNumber}` : null, s.vatId ? `USt-IdNr.: ${s.vatId}` : null]
        .filter(Boolean)
        .join(" · ");
      const bankLine = [data.bankName, data.iban ? `IBAN ${formatIban(data.iban)}` : null, data.bic ? `BIC ${data.bic}` : null]
        .filter(Boolean)
        .join(" · ");
      const contactLine = [s.phone, s.email, s.website].filter(Boolean).join(" · ");
      for (let i = 0; i < range.count; i++) {
        doc.switchToPage(range.start + i);
        doc.page.margins.bottom = 0; // Fußzeile liegt im Randbereich: keine automatische Seitenumbrüche
        doc.moveTo(LEFT, FOOTER_TOP).lineTo(RIGHT, FOOTER_TOP).lineWidth(0.8).strokeColor("#222222").stroke();
        doc.font(FONT_BODY).fontSize(7.5).fillColor("#333333");
        let fy = FOOTER_TOP + 6;
        for (const line of [addrOne, taxLine, bankLine, contactLine]) {
          if (!line) continue;
          doc.text(line, LEFT, fy, { width, align: "center", lineBreak: false });
          fy += 10;
        }
        doc.fillColor("#777777").text(`Seite ${i + 1} / ${range.count} · ${data.number}`, LEFT, fy + 3, { width, align: "center", lineBreak: false });
      }
    } catch (err) {
      reject(err);
      return;
    }

    // ZUGFeRD/Factur-X: XMP-Erweiterung + XML-Anhang. Muss VOR doc.end() passieren
    // (end() schließt das XMP-Paket und ergänzt pdfaid + Output-Intent).
    if (options.facturXml) {
      const pdfkit = doc as unknown as PdfKitPdfaExtras;
      pdfkit.appendXML(buildFacturXXmp());
      const now = new Date();
      pdfkit.file(Buffer.from(options.facturXml, "utf8"), {
        name: FACTURX_FILENAME,
        type: "text/xml",
        description: "Factur-X / ZUGFeRD invoice (EN 16931)", // ASCII, vermeidet UTF-16-Kodierung
        relationship: "Alternative",
        creationDate: now,
        modifiedDate: now,
      });
    }

    doc.end();
  });
}
