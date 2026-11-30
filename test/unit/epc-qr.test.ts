import { describe, it, expect } from "vitest";
import { buildEpcPayload, qrMatrix } from "@/lib/pdf/epc-qr";

describe("EPC-QR (GiroCode)", () => {
  it("baut die Nutzdaten nach EPC069-12", () => {
    const p = buildEpcPayload({
      name: "Hagendorn IT",
      iban: "DE66 3002 0900 5330 6562 94",
      bic: null,
      amountCents: 5950,
      remittance: "Rechnung RE-2026-0001",
    });
    expect(p).toBe("BCD\n002\n1\nSCT\n\nHagendorn IT\nDE66300209005330656294\nEUR59.50\n\n\nRechnung RE-2026-0001");
  });

  it("liefert keinen Code bei ungültiger IBAN, Betrag 0 oder fehlendem Namen", () => {
    const base = { name: "X", iban: "DE66300209005330656294", amountCents: 100, remittance: "R" };
    expect(buildEpcPayload({ ...base, iban: "kaputt" })).toBeNull();
    expect(buildEpcPayload({ ...base, amountCents: 0 })).toBeNull();
    expect(buildEpcPayload({ ...base, name: "  " })).toBeNull();
  });

  it("erzeugt eine quadratische QR-Matrix", () => {
    const m = qrMatrix("BCD\n002\n1\nSCT\n\nTest\nDE66300209005330656294\nEUR1.00\n\n\nR");
    expect(m.length).toBeGreaterThan(20);
    expect(m.every((r) => r.length === m.length)).toBe(true);
  });
});
