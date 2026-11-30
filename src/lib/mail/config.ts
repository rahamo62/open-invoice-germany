/**
 * Mail-Konfiguration aus Umgebungsvariablen (je Instanz in instances/<name>/.env).
 *
 *   SMTP_HOST=mail.example.de
 *   SMTP_PORT=465                 (Standard: 465 bei ssl, sonst 587)
 *   SMTP_SECURITY=ssl             ssl | starttls | none   (Standard: ssl bei Port 465, sonst starttls)
 *   SMTP_USER=rechnung@example.de
 *   SMTP_PASSWORD=...
 *   SMTP_FROM=rechnung@example.de
 *   SMTP_FROM_NAME=Meine Firma   (optional, Standard: Firmenname aus den Einstellungen)
 *   MAIL_COPY_TO=rechnung@example.de   (Kopie/Bcc jeder versendeten Rechnung, Standard: SMTP_FROM; "-" = keine Kopie)
 *   SMTP_TLS_REJECT_UNAUTHORIZED=true    (false nur bei selbstsigniertem Zertifikat)
 */
import { splitAddressList, type SmtpConfig, type SmtpSecurity } from "./smtp";

export interface MailSettings {
  smtp: SmtpConfig;
  fromAddress: string;
  fromName?: string;
  copyTo: string[];
}

export function getMailSettings(): MailSettings | null {
  const env = process.env;
  const host = env.SMTP_HOST?.trim();
  const fromAddress = (env.SMTP_FROM ?? env.SMTP_USER)?.trim();
  if (!host || !fromAddress) return null;

  const port = Number(env.SMTP_PORT) || (env.SMTP_SECURITY === "ssl" ? 465 : 587);
  const raw = env.SMTP_SECURITY?.trim().toLowerCase();
  const security: SmtpSecurity = raw === "ssl" || raw === "starttls" || raw === "none" ? raw : port === 465 ? "ssl" : "starttls";

  const copyRaw = env.MAIL_COPY_TO?.trim();
  const copyTo = copyRaw === "-" ? [] : splitAddressList(copyRaw || fromAddress);

  return {
    smtp: {
      host,
      port,
      security,
      user: env.SMTP_USER?.trim() || undefined,
      password: env.SMTP_PASSWORD,
      rejectUnauthorized: env.SMTP_TLS_REJECT_UNAUTHORIZED?.trim().toLowerCase() !== "false",
    },
    fromAddress,
    fromName: env.SMTP_FROM_NAME?.trim() || undefined,
    copyTo,
  };
}
