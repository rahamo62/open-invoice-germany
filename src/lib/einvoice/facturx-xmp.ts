/**
 * XMP-Metadaten für ZUGFeRD / Factur-X (Version 1.0, Namensraum "1p0").
 *
 * Ein ZUGFeRD-PDF muss im XMP-Paket
 *   1. das PDF/A-Extension-Schema für den Namensraum `fx` deklarieren und
 *   2. die Eigenschaften DocumentType, DocumentFileName, Version und
 *      ConformanceLevel setzen,
 * damit Empfängersoftware das PDF als Factur-X/ZUGFeRD erkennt. `pdfaid`
 * (PDF/A-3b) ergänzt PDFKit selbst (siehe invoice-pdf.ts).
 *
 * Der Namensraum bleibt auch für ZUGFeRD 2.x/Factur-X 1.0x derselbe
 * (`urn:factur-x:pdfa:CrossIndustryDocument:invoice:1p0#`), der Dateiname
 * des Anhangs lautet `factur-x.xml`.
 */

export const FACTURX_XMP_NAMESPACE = "urn:factur-x:pdfa:CrossIndustryDocument:invoice:1p0#";
export const FACTURX_FILENAME = "factur-x.xml";

/** Werte laut Factur-X-Spezifikation (Großschreibung beachten). */
export type FacturXConformanceLevel = "MINIMUM" | "BASIC WL" | "BASIC" | "EN 16931" | "EXTENDED" | "XRECHNUNG";

export interface FacturXXmpOptions {
  /** Profil des eingebetteten XML. Dieses Projekt erzeugt das Profil EN 16931 (Comfort). */
  conformanceLevel?: FacturXConformanceLevel;
  documentFileName?: string;
}

function property(name: string, description: string): string {
  return `
              <rdf:li rdf:parseType="Resource">
                <pdfaProperty:name>${name}</pdfaProperty:name>
                <pdfaProperty:valueType>Text</pdfaProperty:valueType>
                <pdfaProperty:category>external</pdfaProperty:category>
                <pdfaProperty:description>${description}</pdfaProperty:description>
              </rdf:li>`;
}

/** Liefert zwei `rdf:Description`-Blöcke, die in das XMP-Paket (innerhalb von rdf:RDF) eingefügt werden. */
export function buildFacturXXmp(options: FacturXXmpOptions = {}): string {
  const level = options.conformanceLevel ?? "EN 16931";
  const fileName = options.documentFileName ?? FACTURX_FILENAME;

  return `
        <rdf:Description rdf:about=""
            xmlns:pdfaExtension="http://www.aiim.org/pdfa/ns/extension/"
            xmlns:pdfaSchema="http://www.aiim.org/pdfa/ns/schema#"
            xmlns:pdfaProperty="http://www.aiim.org/pdfa/ns/property#">
          <pdfaExtension:schemas>
            <rdf:Bag>
              <rdf:li rdf:parseType="Resource">
                <pdfaSchema:schema>Factur-X PDFA Extension Schema</pdfaSchema:schema>
                <pdfaSchema:namespaceURI>${FACTURX_XMP_NAMESPACE}</pdfaSchema:namespaceURI>
                <pdfaSchema:prefix>fx</pdfaSchema:prefix>
                <pdfaSchema:property>
                  <rdf:Seq>${property("DocumentFileName", "name of the embedded XML invoice file")}${property(
                    "DocumentType",
                    "The type of the hybrid document in capital letters, e.g. INVOICE or ORDER",
                  )}${property("Version", "The actual version of the Factur-X XML schema")}${property(
                    "ConformanceLevel",
                    "The conformance level of the embedded Factur-X data",
                  )}
                  </rdf:Seq>
                </pdfaSchema:property>
              </rdf:li>
            </rdf:Bag>
          </pdfaExtension:schemas>
        </rdf:Description>
        <rdf:Description rdf:about="" xmlns:fx="${FACTURX_XMP_NAMESPACE}">
          <fx:DocumentType>INVOICE</fx:DocumentType>
          <fx:DocumentFileName>${fileName}</fx:DocumentFileName>
          <fx:Version>1.0</fx:Version>
          <fx:ConformanceLevel>${level}</fx:ConformanceLevel>
        </rdf:Description>
        `;
}
