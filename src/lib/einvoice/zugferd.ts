/**
 * ZUGFeRD/Factur-X-Hybrid: PDF/A-3b-Rechnung mit eingebettetem EN-16931-CII-XML.
 *
 * PDF/A-3b, Factur-X-XMP und XML-Anhang entstehen in einem Durchgang in
 * `renderInvoicePdf` (PDFKit). Ein nachträgliches Einbetten per pdf-lib ist
 * bewusst entfernt: pdf-lib erzeugt kein PDF/A-3. Der eingebettete XML-Teil
 * (factur-x.xml) bleibt führend und ist EN-16931-CII-konform
 * (Schematron-validiert, siehe scripts/validate-erechnung.ts).
 */
import { renderInvoicePdf } from "@/lib/pdf/invoice-pdf";
import { buildFacturXCII } from "./cii";
import type { EInvoiceData } from "./types";

export async function renderZugferdPdf(data: EInvoiceData): Promise<Buffer> {
  const cii = buildFacturXCII(data);
  return renderInvoicePdf(data, { facturXml: cii });
}
