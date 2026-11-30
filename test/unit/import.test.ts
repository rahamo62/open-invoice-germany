import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { readXlsx } from "@/lib/import/xlsx-lite";
import { parseCsv } from "@/lib/import/csv";
import { mapCustomerRows } from "@/lib/import/customers";

const fixture = path.join(process.cwd(), "test/fixtures/kunden-beispiel.xlsx");

describe("Kunden-Import", () => {
  it("liest XLSX ohne Zusatzbibliothek (Umlaute, Bool, leere Zellen)", () => {
    const rows = readXlsx(readFileSync(fixture));
    expect(rows[0][0]).toBe("Anzeigename");
    expect(rows[1][0]).toBe("Müller & Söhne GmbH");
    expect(rows[1][8]).toBe("TRUE");
    expect(rows[2][8]).toBe("FALSE");
    expect(rows.every((r) => r.length === rows[0].length)).toBe(true);
  });

  it("bildet Zeilen auf Kunden ab: Ansprechpartner, Länder, E-Mail, inaktiv", () => {
    const res = mapCustomerRows(readXlsx(readFileSync(fixture)));
    expect(res.skippedInactive).toBe(1);
    const names = res.customers.map((c) => c.name);
    expect(names).toEqual(["Müller & Söhne GmbH", "Hans Privat"]); // Erika wird Ansprechpartner, Alte Firma ist inaktiv
    const mueller = res.customers[0];
    expect(mueller).toMatchObject({
      type: "BUSINESS",
      addressLine1: "Hauptstr. 1",
      postalCode: "74821",
      city: "Mosbach",
      countryCode: "DE",
      email: "info@mueller.example",
      vatId: "DE123456789",
      contactName: "Erika Beispiel",
    });
    expect(mueller.issues).toEqual([]);
    expect(res.customers[1].type).toBe("CONSUMER");
  });

  it("markiert unvollständige Adressen, legt den Kunden aber an", () => {
    const res = mapCustomerRows([
      ["Name", "Ort"],
      ["Nur Name", "Hamburg"],
    ]);
    expect(res.customers).toHaveLength(1);
    expect(res.customers[0].issues.join(" ")).toMatch(/Adresse unvollständig \(Straße, PLZ\)/);
  });

  it("meldet fehlende Namensspalte", () => {
    expect(mapCustomerRows([["Foo"], ["bar"]]).fatal).toMatch(/Namensspalte/);
  });

  it("parst CSV mit Semikolon, Anführungszeichen und BOM", () => {
    const rows = parseCsv('﻿Name;Ort\r\n"Meier; Söhne";"Köln"\r\n');
    expect(rows).toEqual([["Name", "Ort"], ["Meier; Söhne", "Köln"]]);
  });
});
