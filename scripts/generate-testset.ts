/**
 * Erzeugt einen Testsatz aus fünf Rechnungsfällen und schreibt je Fall:
 *   <fall>-xrechnung.xml  (UBL, XRechnung)
 *   <fall>-cii.xml        (CII, EN 16931, das XML im ZUGFeRD)
 *   <fall>-zugferd.pdf    (Hybrid-PDF mit eingebettetem CII)
 *
 * Aufruf (im Projektordner):  npx tsx scripts/generate-testset.ts [ausgabeordner]
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildXRechnungUBL } from "@/lib/einvoice/xrechnung";
import { buildFacturXCII } from "@/lib/einvoice/cii";
import { renderZugferdPdf } from "@/lib/einvoice/zugferd";
import { validateXRechnung } from "@/lib/einvoice/en16931-core";
import type { EInvoiceData, EInvoiceLine } from "@/lib/einvoice/types";

const seller = {
  name: "Muster Handwerk GmbH",
  addressLine1: "Lindenstr. 5",
  postalCode: "21337",
  city: "Lüneburg",
  countryCode: "DE",
  vatId: "DE123456789",
  email: "info@muster-handwerk.de",
  phone: "+49 4131 999000",
  contactName: "Erika Muster",
};
const buyer = {
  name: "Beispiel AG",
  addressLine1: "Hafenstr. 12",
  postalCode: "20457",
  city: "Hamburg",
  countryCode: "DE",
  vatId: "DE987654321",
  email: "buchhaltung@beispiel.de",
};
const base = {
  currency: "EUR",
  issueDate: new Date("2026-10-19"),
  dueDate: new Date("2026-11-02"),
  deliveryDate: new Date("2026-10-15"),
  paymentTerms: "Zahlbar innerhalb von 14 Tagen ohne Abzug.",
  seller,
  buyer,
  iban: "DE02120300000000202051",
  bic: "BYLADEM1001",
  bankName: "Muster Bank",
};

function line(id: string, description: string, qtyMilli: number, unit: string, priceCents: number, rate: number, cat: string): EInvoiceLine {
  return {
    id,
    description,
    quantityMilli: qtyMilli,
    unit,
    unitNetPriceCents: priceCents,
    lineNetCents: Math.round((qtyMilli / 1000) * priceCents),
    taxRate: rate,
    taxCategory: cat,
  };
}

const cases: Record<string, EInvoiceData> = {
  // 1) Standard 19 %
  "1-standard-19": {
    ...base,
    number: "RE-2026-1001",
    type: "INVOICE",
    lines: [line("1", "Beratung vor Ort", 3000, "HUR", 9500, 19, "S"), line("2", "Wartungspauschale", 1000, "C62", 14900, 19, "S")],
    taxSubtotals: [{ taxCategory: "S", taxRate: 19, netCents: 43400, taxCents: 8246 }],
    netTotalCents: 43400,
    taxTotalCents: 8246,
    grossTotalCents: 51646,
    payableCents: 51646,
  },
  // 2) Gemischt 19 % und 7 %
  "2-gemischt-19-7": {
    ...base,
    number: "RE-2026-1002",
    type: "INVOICE",
    lines: [line("1", "Dienstleistung", 2000, "HUR", 10000, 19, "S"), line("2", "Fachbuch", 1000, "C62", 5000, 7, "S")],
    taxSubtotals: [
      { taxCategory: "S", taxRate: 19, netCents: 20000, taxCents: 3800 },
      { taxCategory: "S", taxRate: 7, netCents: 5000, taxCents: 350 },
    ],
    netTotalCents: 25000,
    taxTotalCents: 4150,
    grossTotalCents: 29150,
    payableCents: 29150,
  },
  // 3) Reverse Charge (§ 13b UStG)
  "3-reverse-charge": {
    ...base,
    number: "RE-2026-1003",
    type: "INVOICE",
    notes: "Steuerschuldnerschaft des Leistungsempfängers (§ 13b UStG).",
    lines: [line("1", "Bauleistung", 1000, "C62", 100000, 0, "AE")],
    taxSubtotals: [{ taxCategory: "AE", taxRate: 0, netCents: 100000, taxCents: 0 }],
    netTotalCents: 100000,
    taxTotalCents: 0,
    grossTotalCents: 100000,
    payableCents: 100000,
  },
  // 4) Gutschrift zu Rechnung 1001
  "4-gutschrift": {
    ...base,
    number: "GS-2026-1004",
    type: "CREDIT_NOTE",
    precedingInvoiceNumber: "RE-2026-1001",
    precedingInvoiceDate: new Date("2026-10-19"),
    lines: [line("1", "Gutschrift Wartungspauschale", 1000, "C62", 14900, 19, "S")],
    taxSubtotals: [{ taxCategory: "S", taxRate: 19, netCents: 14900, taxCents: 2831 }],
    netTotalCents: 14900,
    taxTotalCents: 2831,
    grossTotalCents: 17731,
    payableCents: 17731,
  },
  // 5) Behörde mit Leitweg-ID (BT-10)
  "5-behoerde-leitweg": {
    ...base,
    number: "RE-2026-1005",
    type: "INVOICE",
    buyerReference: "04011000-12345-86",
    buyer: { ...buyer, name: "Stadt Beispielhausen", vatId: null, email: "rechnungseingang@beispielhausen.example" },
    lines: [line("1", "Wartung Server", 1000, "C62", 50000, 19, "S")],
    taxSubtotals: [{ taxCategory: "S", taxRate: 19, netCents: 50000, taxCents: 9500 }],
    netTotalCents: 50000,
    taxTotalCents: 9500,
    grossTotalCents: 59500,
    payableCents: 59500,
  },
};

async function main() {
  const out = process.argv[2] ?? "tmp/testset";
  mkdirSync(out, { recursive: true });
  let failed = 0;
  for (const [name, data] of Object.entries(cases)) {
    try {
      const ubl = buildXRechnungUBL(data);
      const core = validateXRechnung(data, ubl);
      if (!core.valid) {
        failed++;
        console.error(`[${name}] Kernregeln verletzt:\n  - ${core.errors.join("\n  - ")}`);
      }
      writeFileSync(join(out, `${name}-xrechnung.xml`), ubl, "utf8");
      writeFileSync(join(out, `${name}-cii.xml`), buildFacturXCII(data), "utf8");
      writeFileSync(join(out, `${name}-zugferd.pdf`), await renderZugferdPdf(data));
      console.log(`[${name}] geschrieben`);
    } catch (e) {
      failed++;
      console.error(`[${name}] FEHLER beim Erzeugen: ${(e as Error).message}`);
    }
  }
  console.log(failed === 0 ? `Fertig: ${out}` : `Fertig mit ${failed} Problem(en): ${out}`);
  process.exit(failed === 0 ? 0 : 1);
}

main();
