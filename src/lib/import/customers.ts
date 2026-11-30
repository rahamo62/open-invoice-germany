/**
 * Bildet eine Kunden-Tabelle (Odoo-Export "Kontakte", Excel, CSV) auf Kunden der App ab.
 * Spalten werden über ihre Überschrift erkannt (deutsch/englisch); fehlende Spalten sind erlaubt.
 */

export interface ImportedCustomer {
  name: string;
  type: "BUSINESS" | "CONSUMER";
  contactName: string | null;
  addressLine1: string;
  postalCode: string;
  city: string;
  countryCode: string;
  email: string | null;
  phone: string | null;
  vatId: string | null;
  issues: string[];
}

export interface CustomerImportResult {
  customers: ImportedCustomer[];
  skippedInactive: number;
  recognizedColumns: string[];
  ignoredColumns: string[];
  fatal?: string;
}

const FIELD_ALIASES: Record<string, string[]> = {
  name: ["anzeigename", "name", "firmenname", "kunde", "kundenname", "firma", "displayname"],
  street: ["strasse", "strassenr", "strasseundnr", "adresse", "anschrift", "street", "strasse1"],
  zip: ["plz", "postleitzahl", "zip", "postalcode"],
  city: ["stadt", "ort", "city"],
  country: ["land", "country", "laendercode", "landcode"],
  email: ["email", "emailadresse", "mail"],
  phone: ["telefon", "tel", "phone", "mobil", "mobiltelefon", "telefonnummer"],
  vat: ["ustidnr", "ustid", "umsatzsteuerid", "vat", "steuerid", "ustidentifikationsnummer"],
  isCompany: ["isteinunternehmen", "istunternehmen", "unternehmen", "iscompany"],
  parent: ["zugehoerigesunternehmen", "uebergeordnetesunternehmen", "parent", "parentcompany"],
  active: ["aktiv", "active"],
  contact: ["ansprechpartner", "kontakt", "kontaktperson", "contactname"],
};

const COUNTRY_CODES: Record<string, string> = {
  deutschland: "DE", germany: "DE", de: "DE",
  oesterreich: "AT", austria: "AT", at: "AT",
  schweiz: "CH", switzerland: "CH", ch: "CH",
  niederlande: "NL", netherlands: "NL", nl: "NL",
  belgien: "BE", belgium: "BE", be: "BE",
  frankreich: "FR", france: "FR", fr: "FR",
  italien: "IT", italy: "IT", it: "IT",
  spanien: "ES", spain: "ES", es: "ES",
  polen: "PL", poland: "PL", pl: "PL",
  tschechien: "CZ", czechia: "CZ", cz: "CZ",
  daenemark: "DK", denmark: "DK", dk: "DK",
  luxemburg: "LU", luxembourg: "LU", lu: "LU",
  vereinigteskoenigreich: "GB", unitedkingdom: "GB", gb: "GB",
  usa: "US", vereinigtestaaten: "US", us: "US",
};

export function normHeader(h: string): string {
  return h
    .toLowerCase()
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/ß/g, "ss")
    .replace(/[^a-z0-9]/g, "");
}

function isTrue(v: string): boolean {
  return ["true", "wahr", "ja", "1", "x", "yes"].includes(v.trim().toLowerCase());
}
function isFalse(v: string): boolean {
  return ["false", "falsch", "nein", "0", "no"].includes(v.trim().toLowerCase());
}

function countryCode(raw: string, issues: string[]): string {
  const v = raw.trim();
  if (!v) return "DE";
  const code = COUNTRY_CODES[normHeader(v)];
  if (code) return code;
  issues.push(`Land „${v}“ unbekannt, DE angenommen`);
  return "DE";
}

export function mapCustomerRows(table: string[][]): CustomerImportResult {
  const empty = { customers: [], skippedInactive: 0, recognizedColumns: [], ignoredColumns: [] };
  if (table.length < 2) return { ...empty, fatal: "Die Datei enthält keine Datenzeilen." };
  const header = table[0];
  const col: Record<string, number> = {};
  const recognized: string[] = [];
  const ignored: string[] = [];
  header.forEach((h, i) => {
    const n = normHeader(h);
    const field = Object.keys(FIELD_ALIASES).find((f) => col[f] === undefined && FIELD_ALIASES[f].includes(n));
    if (field) {
      col[field] = i;
      recognized.push(h);
    } else if (h.trim()) ignored.push(h);
  });
  if (col.name === undefined) {
    return { ...empty, recognizedColumns: recognized, ignoredColumns: ignored, fatal: "Keine Namensspalte gefunden (erwartet z. B. „Anzeigename“ oder „Name“)." };
  }
  const get = (row: string[], f: string) => (col[f] === undefined ? "" : (row[col[f]] ?? "").trim());

  type Raw = { row: string[]; name: string; isCompany: boolean; parent: string };
  const raws: Raw[] = [];
  let skippedInactive = 0;
  for (const row of table.slice(1)) {
    const name = get(row, "name");
    if (!name) continue;
    if (isFalse(get(row, "active"))) {
      skippedInactive++;
      continue;
    }
    const companyCell = get(row, "isCompany");
    raws.push({ row, name, isCompany: companyCell === "" ? true : isTrue(companyCell), parent: get(row, "parent") });
  }

  // Personen mit zugehörigem Unternehmen werden Ansprechpartner dieses Unternehmens.
  const byName = new Map(raws.map((r) => [r.name.toLowerCase(), r]));
  const contactFor = new Map<string, string[]>();
  const absorbed = new Set<Raw>();
  for (const r of raws) {
    if (!r.isCompany && r.parent) {
      const parentName = r.parent.replace(/,.*$/, "").trim(); // Odoo: "Firma, Person"
      const p = byName.get(parentName.toLowerCase());
      if (p && p !== r) {
        contactFor.set(p.name.toLowerCase(), [...(contactFor.get(p.name.toLowerCase()) ?? []), r.name]);
        absorbed.add(r);
      }
    }
  }

  const seen = new Set<string>();
  const customers: ImportedCustomer[] = [];
  for (const r of raws) {
    if (absorbed.has(r)) continue;
    const key = r.name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const issues: string[] = [];
    let email = get(r.row, "email").split(/[;,\s]+/)[0] ?? "";
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      issues.push(`E-Mail „${email}“ ungültig, weggelassen`);
      email = "";
    }
    const street = get(r.row, "street");
    const zip = get(r.row, "zip");
    const city = get(r.row, "city");
    const missing = [!street && "Straße", !zip && "PLZ", !city && "Ort"].filter(Boolean);
    if (missing.length) issues.push(`Adresse unvollständig (${missing.join(", ")}) – vor der ersten Rechnung ergänzen`);
    const contacts = [get(r.row, "contact"), ...(contactFor.get(key) ?? [])].filter(Boolean);
    customers.push({
      name: r.name,
      type: r.isCompany ? "BUSINESS" : "CONSUMER",
      contactName: contacts.length ? contacts.join(", ") : null,
      addressLine1: street,
      postalCode: zip,
      city,
      countryCode: countryCode(get(r.row, "country"), issues),
      email: email || null,
      phone: get(r.row, "phone") || null,
      vatId: get(r.row, "vat").replace(/\s+/g, "") || null,
      issues,
    });
  }
  return { customers, skippedInactive, recognizedColumns: recognized, ignoredColumns: ignored };
}
