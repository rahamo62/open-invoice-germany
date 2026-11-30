/**
 * Rechnung per E-Mail versenden (nur festgeschriebene Belege).
 *
 * Anhang: ZUGFeRD (PDF/A-3 mit eingebetteter CII-XML) oder XRechnung (UBL-XML).
 * Jede versendete Mail geht zusätzlich als Bcc an MAIL_COPY_TO (Standard: Absender).
 * Der Versand wird im append-only Änderungsprotokoll vermerkt (Aktion EMAIL_SENT);
 * ein festgeschriebener Beleg wechselt dabei auf den Status SENT ("Versendet").
 */
import { dbInternal } from "@/lib/db";
import { appendChangeLog } from "@/domain/audit";
import { loadEInvoiceData } from "@/lib/einvoice/load";
import { renderZugferdPdf } from "@/lib/einvoice/zugferd";
import { buildXRechnungUBL } from "@/lib/einvoice/xrechnung";
import { validateXRechnung } from "@/lib/einvoice/en16931-core";
import { getMailSettings } from "@/lib/mail/config";
import { sendMail, isValidEmail, SmtpError, type MailAttachment, type SendResult } from "@/lib/mail/smtp";
import { documentTitle } from "@/lib/mail/invoice-mail-text";

export type SendFormat = "ZUGFERD" | "XRECHNUNG";

export interface SendInvoiceInput {
  to: string[];
  cc?: string[];
  subject: string;
  text: string;
  format: SendFormat;
}

export class SendInvoiceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SendInvoiceError";
  }
}

export interface SentRecord {
  at: string;
  to: string[];
  cc: string[];
  bcc: string[];
  format: SendFormat;
  attachment: string;
  messageId: string;
}

export async function sendInvoiceEmail(invoiceId: string, input: SendInvoiceInput, opts: { actor?: string } = {}) {
  const settings = getMailSettings();
  if (!settings) {
    throw new SendInvoiceError(
      "E-Mail-Versand ist nicht eingerichtet: SMTP_HOST und SMTP_FROM fehlen in der .env der Instanz.",
    );
  }

  const to = input.to.map((a) => a.trim()).filter(Boolean);
  const cc = (input.cc ?? []).map((a) => a.trim()).filter(Boolean);
  if (!to.length) throw new SendInvoiceError("Bitte mindestens eine Empfängeradresse angeben.");
  for (const a of [...to, ...cc]) {
    if (!isValidEmail(a)) throw new SendInvoiceError(`Ungültige E-Mail-Adresse: ${a}`);
  }
  if (!input.subject.trim()) throw new SendInvoiceError("Bitte einen Betreff angeben.");

  const loaded = await loadEInvoiceData(invoiceId);
  if (!loaded) throw new SendInvoiceError("Rechnung nicht gefunden.");
  const { invoice, data } = loaded;
  if (invoice.status === "DRAFT") {
    throw new SendInvoiceError("Entwürfe können nicht versendet werden. Bitte zuerst festschreiben.");
  }

  const base = `${documentTitle(invoice.type)}_${invoice.number ?? "Beleg"}`.replace(/[^A-Za-z0-9._-]/g, "_");
  let attachment: MailAttachment;
  if (input.format === "XRECHNUNG") {
    const xml = buildXRechnungUBL(data);
    const report = validateXRechnung(data, xml);
    if (!report.valid) {
      const issues = report.errors.map((e) => `• ${e}`).join("\n");
      throw new SendInvoiceError(`XRechnung ist nicht gültig und wurde nicht versendet:\n${issues}`);
    }
    attachment = { filename: `${base}.xml`, contentType: "application/xml", content: Buffer.from(xml, "utf8") };
  } else {
    const pdf = await renderZugferdPdf(data);
    attachment = { filename: `${base}.pdf`, contentType: "application/pdf", content: pdf };
  }

  // Kopie nicht doppelt schicken, wenn sie ohnehin Empfänger ist
  const bcc = settings.copyTo.filter((a) => !to.includes(a) && !cc.includes(a));

  let result: SendResult;
  try {
    result = await sendMail(settings.smtp, {
      from: { name: settings.fromName ?? invoice.org.legalName, address: settings.fromAddress },
      to,
      cc,
      bcc,
      subject: input.subject.trim(),
      text: input.text,
      attachments: [attachment],
    });
  } catch (e) {
    const msg = e instanceof SmtpError ? e.message : (e as Error).message;
    throw new SendInvoiceError(`Versand fehlgeschlagen: ${msg}`);
  }

  const now = new Date();
  const record: SentRecord = {
    at: now.toISOString(),
    to,
    cc,
    bcc,
    format: input.format,
    attachment: attachment.filename,
    messageId: result.messageId,
  };

  await dbInternal.$transaction(async (tx) => {
    // Nur FINALIZED -> SENT. Bezahlte/teilbezahlte/stornierte Belege behalten ihren Status.
    if (invoice.status === "FINALIZED") {
      await tx.invoice.update({ where: { id: invoice.id }, data: { status: "SENT" } });
    }
    await appendChangeLog(tx, {
      orgId: invoice.orgId,
      entity: "INVOICE",
      entityId: invoice.id,
      action: "EMAIL_SENT",
      actor: opts.actor ?? "system",
      at: now,
      diff: { ...record, ...(invoice.status === "FINALIZED" ? { status: "SENT" } : {}) },
    });
  });

  return record;
}

/** Versandverlauf eines Belegs (neueste zuerst). */
export async function listSentEmails(invoiceId: string): Promise<SentRecord[]> {
  const rows = await dbInternal.changeLog.findMany({
    where: { entity: "INVOICE", entityId: invoiceId, action: "EMAIL_SENT" },
    orderBy: { id: "desc" },
    select: { diffJson: true },
  });
  return rows.map((r) => JSON.parse(r.diffJson) as SentRecord);
}
