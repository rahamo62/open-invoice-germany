/** Vorschläge für Betreff und Text der Rechnungs-Mail (im Dialog noch änderbar). */
import { formatCents } from "@/lib/money";

export function documentTitle(type: string): string {
  if (type === "CREDIT_NOTE") return "Gutschrift";
  if (type === "CORRECTION") return "Korrekturrechnung";
  return "Rechnung";
}

const deDate = (d: Date) => new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin" }).format(d);

interface MailTextInput {
  type: string;
  number: string | null;
  issueDate: Date;
  dueDate: Date | null;
  grossTotalCents: number;
  currency: string;
  customer: { contactName: string | null; leitwegId: string | null };
  org: { legalName: string; ownerName?: string | null; phone?: string | null; email?: string | null; website?: string | null };
}

/** Behörden mit Leitweg-ID bekommen XRechnung, alle anderen ZUGFeRD. */
export function defaultSendFormat(inv: MailTextInput): "ZUGFERD" | "XRECHNUNG" {
  return inv.customer.leitwegId ? "XRECHNUNG" : "ZUGFERD";
}

export function defaultMailSubject(inv: MailTextInput): string {
  return `${documentTitle(inv.type)} ${inv.number ?? ""} – ${inv.org.legalName}`.trim();
}

export function defaultMailText(inv: MailTextInput): string {
  const title = documentTitle(inv.type);
  const isCredit = inv.type === "CREDIT_NOTE";
  const amount = formatCents(inv.grossTotalCents, inv.currency);
  const greeting = inv.customer.contactName?.trim() ? `Guten Tag ${inv.customer.contactName.trim()},` : "Sehr geehrte Damen und Herren,";
  const format =
    defaultSendFormat(inv) === "XRECHNUNG"
      ? "Die Rechnung ist als E-Rechnung im Format XRechnung (XML) beigefügt."
      : "Die Rechnung ist als E-Rechnung im ZUGFeRD-Format beigefügt (PDF mit eingebetteten XML-Daten).";

  const lines = [
    greeting,
    "",
    `anbei erhalten Sie unsere ${title} ${inv.number ?? ""} vom ${deDate(inv.issueDate)} über ${amount}.`,
  ];
  if (!isCredit && inv.dueDate) {
    lines.push(`Bitte überweisen Sie den Betrag bis zum ${deDate(inv.dueDate)} unter Angabe der Rechnungsnummer.`);
  } else if (isCredit) {
    lines.push("Der Betrag wird Ihnen gutgeschrieben bzw. erstattet.");
  }
  lines.push("", isCredit ? format.replace("Die Rechnung", "Die Gutschrift") : format, "", "Bei Fragen sind wir gerne für Sie da.", "", "Mit freundlichen Grüßen");
  if (inv.org.ownerName?.trim()) lines.push(inv.org.ownerName.trim());
  lines.push(inv.org.legalName);
  const contact = [inv.org.phone && `Tel. ${inv.org.phone}`, inv.org.email, inv.org.website].filter(Boolean).join(" · ");
  if (contact) lines.push(contact);
  return lines.join("\n");
}
