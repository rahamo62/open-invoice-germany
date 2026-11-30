/**
 * Schlanker SMTP-Client (ohne Zusatzpaket) für den Rechnungsversand.
 *
 * Unterstützt: SSL/TLS direkt (Port 465), STARTTLS (Port 587), AUTH PLAIN/LOGIN,
 * MIME multipart/mixed mit Anhängen (Base64), UTF-8 in Betreff/Namen/Text.
 * Bcc-Empfänger werden nur im SMTP-Umschlag angegeben, nie im Header.
 */
import net from "node:net";
import tls from "node:tls";
import { randomBytes } from "node:crypto";

export type SmtpSecurity = "ssl" | "starttls" | "none";

export interface SmtpConfig {
  host: string;
  port: number;
  security: SmtpSecurity;
  user?: string;
  password?: string;
  /** false erlaubt selbstsignierte Zertifikate (nur intern sinnvoll). */
  rejectUnauthorized: boolean;
  /** Name für EHLO; Standard: Domain der Absenderadresse. */
  heloName?: string;
  timeoutMs?: number;
}

export interface MailAddress {
  name?: string;
  address: string;
}

export interface MailAttachment {
  filename: string;
  contentType: string;
  content: Buffer;
}

export interface MailMessage {
  from: MailAddress;
  to: string[];
  cc?: string[];
  bcc?: string[];
  replyTo?: string;
  subject: string;
  text: string;
  attachments?: MailAttachment[];
}

export interface SendResult {
  messageId: string;
  accepted: string[];
  response: string;
}

export class SmtpError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SmtpError";
  }
}

const EMAIL_RE = /^[^\s@<>(),;:"[\]\\]+@[^\s@<>(),;:"[\]\\]+\.[^\s@<>(),;:"[\]\\]+$/;

export function isValidEmail(addr: string): boolean {
  return EMAIL_RE.test(addr);
}

/** Zerlegt "a@x.de; b@y.de, c@z.de" in einzelne, getrimmte Adressen. */
export function splitAddressList(list: string): string[] {
  return list
    .split(/[;,\s]+/)
    .map((a) => a.trim())
    .filter(Boolean);
}

// ───────────────────────────── MIME ─────────────────────────────

const isPlainAscii = (s: string) => /^[\x20-\x7e]*$/.test(s);

/** RFC 2047: Header-Text bei Bedarf als UTF-8-Base64-"encoded words" (ohne zerrissene Zeichen). */
export function encodeHeaderText(text: string): string {
  const clean = text.replace(/[\r\n]+/g, " ");
  if (isPlainAscii(clean)) return clean;
  const words: string[] = [];
  let chunk = "";
  let chunkBytes = 0;
  for (const ch of clean) {
    const n = Buffer.byteLength(ch, "utf8");
    if (chunkBytes + n > 45) {
      words.push(chunk);
      chunk = "";
      chunkBytes = 0;
    }
    chunk += ch;
    chunkBytes += n;
  }
  if (chunk) words.push(chunk);
  return words.map((w) => `=?UTF-8?B?${Buffer.from(w, "utf8").toString("base64")}?=`).join("\r\n ");
}

function formatAddress(a: MailAddress): string {
  if (!a.name) return `<${a.address}>`;
  const name = isPlainAscii(a.name) ? `"${a.name.replace(/["\\]/g, "\\$&")}"` : encodeHeaderText(a.name);
  return `${name} <${a.address}>`;
}

/** Quoted-Printable (RFC 2045) für den Textteil, Zeilen max. 76 Zeichen. */
export function encodeQuotedPrintable(text: string): string {
  return text
    .replace(/\r\n|\r/g, "\n")
    .split("\n")
    .map((line) => {
      const bytes = Buffer.from(line, "utf8");
      let out = "";
      let cur = "";
      for (let i = 0; i < bytes.length; i++) {
        const b = bytes[i];
        const isLast = i === bytes.length - 1;
        const literal = (b >= 33 && b <= 126 && b !== 61) || ((b === 32 || b === 9) && !isLast);
        const enc = literal ? String.fromCharCode(b) : `=${b.toString(16).toUpperCase().padStart(2, "0")}`;
        if (cur.length + enc.length > 75) {
          out += `${cur}=\r\n`;
          cur = "";
        }
        cur += enc;
      }
      return out + cur;
    })
    .join("\r\n");
}

function base64Lines(buf: Buffer): string {
  return (buf.toString("base64").match(/.{1,76}/g) ?? []).join("\r\n");
}

function safeFilename(name: string): string {
  return name.replace(/[^A-Za-z0-9._-]/g, "_");
}

function rfc2822Date(d: Date): string {
  return d.toUTCString().replace(/GMT$/, "+0000");
}

/** Baut die komplette Nachricht (Header + Body) mit CRLF-Zeilenenden. */
export function buildMimeMessage(msg: MailMessage, opts: { messageId: string; date?: Date }): string {
  const boundary = `----=_OIG_${randomBytes(12).toString("hex")}`;
  const headers = [
    `From: ${formatAddress(msg.from)}`,
    `To: ${msg.to.map((a) => `<${a}>`).join(",\r\n ")}`,
    ...(msg.cc?.length ? [`Cc: ${msg.cc.map((a) => `<${a}>`).join(",\r\n ")}`] : []),
    ...(msg.replyTo ? [`Reply-To: <${msg.replyTo}>`] : []),
    `Subject: ${encodeHeaderText(msg.subject)}`,
    `Date: ${rfc2822Date(opts.date ?? new Date())}`,
    `Message-ID: ${opts.messageId}`,
    "MIME-Version: 1.0",
    "X-Mailer: OpenInvoice Germany",
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
  ];

  const parts: string[] = [
    [
      "Content-Type: text/plain; charset=utf-8",
      "Content-Transfer-Encoding: quoted-printable",
      "",
      encodeQuotedPrintable(msg.text),
    ].join("\r\n"),
  ];
  for (const att of msg.attachments ?? []) {
    const fn = safeFilename(att.filename);
    parts.push(
      [
        `Content-Type: ${att.contentType}; name="${fn}"`,
        "Content-Transfer-Encoding: base64",
        `Content-Disposition: attachment; filename="${fn}"`,
        "",
        base64Lines(att.content),
      ].join("\r\n"),
    );
  }

  return (
    headers.join("\r\n") +
    "\r\n\r\nDies ist eine mehrteilige Nachricht im MIME-Format.\r\n" +
    parts.map((p) => `--${boundary}\r\n${p}\r\n`).join("") +
    `--${boundary}--\r\n`
  );
}

// ─────────────────────────── SMTP-Dialog ───────────────────────────

interface SmtpResponse {
  code: number;
  lines: string[];
}

class SmtpConnection {
  private buf = "";
  private pending: string[] = [];
  private waiters: Array<{ resolve: (r: SmtpResponse) => void; reject: (e: Error) => void }> = [];
  private error: Error | null = null;

  constructor(
    public socket: net.Socket,
    private readonly timeoutMs: number,
  ) {
    this.attach(socket);
  }

  attach(socket: net.Socket) {
    this.socket = socket;
    socket.on("data", (d: Buffer) => this.onData(d.toString("utf8")));
    socket.on("error", (e) => this.fail(new SmtpError(`Verbindungsfehler: ${e.message}`)));
    socket.on("close", () => this.fail(new SmtpError("Der Mailserver hat die Verbindung beendet.")));
    socket.setTimeout(this.timeoutMs, () => {
      this.fail(new SmtpError("Zeitüberschreitung beim Mailserver."));
      socket.destroy();
    });
  }

  detach() {
    this.socket.removeAllListeners("data");
    this.socket.removeAllListeners("error");
    this.socket.removeAllListeners("close");
    this.socket.setTimeout(0);
  }

  private onData(chunk: string) {
    this.buf += chunk;
    let i: number;
    while ((i = this.buf.indexOf("\n")) >= 0) {
      this.pending.push(this.buf.slice(0, i).replace(/\r$/, ""));
      this.buf = this.buf.slice(i + 1);
    }
    this.flush();
  }

  private flush() {
    while (this.waiters.length) {
      const end = this.pending.findIndex((l) => /^\d{3}(?: |$)/.test(l));
      if (end < 0) return;
      const lines = this.pending.splice(0, end + 1);
      const code = parseInt(lines[end].slice(0, 3), 10);
      this.waiters.shift()!.resolve({ code, lines: lines.map((l) => l.slice(4)) });
    }
  }

  private fail(err: Error) {
    if (!this.error) this.error = err;
    for (const w of this.waiters.splice(0)) w.reject(this.error);
  }

  read(): Promise<SmtpResponse> {
    if (this.error) return Promise.reject(this.error);
    return new Promise((resolve, reject) => {
      this.waiters.push({ resolve, reject });
      this.flush();
    });
  }

  /** Sendet eine Zeile und erwartet einen der Codes. `label` ersetzt die Zeile in Fehlermeldungen (Passwörter!). */
  async cmd(line: string, expect: number[], label?: string): Promise<SmtpResponse> {
    this.socket.write(`${line}\r\n`);
    const r = await this.read();
    if (!expect.includes(r.code)) {
      throw new SmtpError(`Mailserver lehnt ${label ?? line.split(" ")[0]} ab: ${r.code} ${r.lines.join(" ")}`.trim());
    }
    return r;
  }
}

function connectSocket(cfg: SmtpConfig): Promise<net.Socket> {
  return new Promise((resolve, reject) => {
    const onError = (e: Error) => reject(new SmtpError(`Mailserver ${cfg.host}:${cfg.port} nicht erreichbar: ${e.message}`));
    if (cfg.security === "ssl") {
      const s = tls.connect({ host: cfg.host, port: cfg.port, servername: cfg.host, rejectUnauthorized: cfg.rejectUnauthorized });
      s.once("secureConnect", () => {
        s.off("error", onError);
        resolve(s);
      });
      s.once("error", onError);
    } else {
      const s = net.connect({ host: cfg.host, port: cfg.port });
      s.once("connect", () => {
        s.off("error", onError);
        resolve(s);
      });
      s.once("error", onError);
    }
  });
}

function upgradeToTls(plain: net.Socket, cfg: SmtpConfig): Promise<tls.TLSSocket> {
  return new Promise((resolve, reject) => {
    const s = tls.connect({ socket: plain, servername: cfg.host, rejectUnauthorized: cfg.rejectUnauthorized });
    s.once("secureConnect", () => resolve(s));
    s.once("error", (e) => reject(new SmtpError(`TLS-Aufbau (STARTTLS) fehlgeschlagen: ${e.message}`)));
  });
}

/** Verschickt eine Nachricht. Wirft SmtpError mit verständlicher Meldung. */
export async function sendMail(cfg: SmtpConfig, msg: MailMessage): Promise<SendResult> {
  const recipients = [...new Set([...msg.to, ...(msg.cc ?? []), ...(msg.bcc ?? [])].map((a) => a.trim()))];
  if (!msg.to.length) throw new SmtpError("Kein Empfänger angegeben.");
  for (const a of [msg.from.address, ...recipients]) {
    if (!isValidEmail(a)) throw new SmtpError(`Ungültige E-Mail-Adresse: ${a}`);
  }
  if (cfg.user && cfg.security === "none") {
    throw new SmtpError("Anmeldung am Mailserver nur über verschlüsselte Verbindung (SMTP_SECURITY=ssl oder starttls).");
  }

  const domain = msg.from.address.split("@")[1];
  const messageId = `<${Date.now().toString(36)}.${randomBytes(8).toString("hex")}@${domain}>`;
  const helo = cfg.heloName ?? domain;
  const data = buildMimeMessage(msg, { messageId });

  const conn = new SmtpConnection(await connectSocket(cfg), cfg.timeoutMs ?? 30_000);
  try {
    const greet = await conn.read();
    if (greet.code !== 220) throw new SmtpError(`Unerwartete Begrüßung vom Mailserver: ${greet.code} ${greet.lines.join(" ")}`);

    let caps = (await conn.cmd(`EHLO ${helo}`, [250])).lines.map((l) => l.toUpperCase());

    if (cfg.security === "starttls") {
      if (!caps.some((c) => c.startsWith("STARTTLS"))) throw new SmtpError("Der Mailserver bietet kein STARTTLS an.");
      await conn.cmd("STARTTLS", [220]);
      conn.detach();
      conn.attach(await upgradeToTls(conn.socket, cfg));
      caps = (await conn.cmd(`EHLO ${helo}`, [250])).lines.map((l) => l.toUpperCase());
    }

    if (cfg.user) {
      const authLine = caps.find((c) => c.startsWith("AUTH")) ?? "";
      const pass = cfg.password ?? "";
      if (/\bPLAIN\b/.test(authLine) || !/\bLOGIN\b/.test(authLine)) {
        const token = Buffer.from(`\0${cfg.user}\0${pass}`, "utf8").toString("base64");
        await conn.cmd(`AUTH PLAIN ${token}`, [235], "die Anmeldung (Benutzer/Passwort prüfen)");
      } else {
        await conn.cmd("AUTH LOGIN", [334]);
        await conn.cmd(Buffer.from(cfg.user, "utf8").toString("base64"), [334], "den Benutzernamen");
        await conn.cmd(Buffer.from(pass, "utf8").toString("base64"), [235], "die Anmeldung (Benutzer/Passwort prüfen)");
      }
    }

    await conn.cmd(`MAIL FROM:<${msg.from.address}>`, [250]);
    const accepted: string[] = [];
    for (const r of recipients) {
      await conn.cmd(`RCPT TO:<${r}>`, [250, 251], `den Empfänger ${r}`);
      accepted.push(r);
    }
    await conn.cmd("DATA", [354]);
    // Dot-Stuffing: Zeilen, die mit "." beginnen, verdoppeln
    conn.socket.write(data.replace(/^\./gm, ".."));
    const done = await conn.cmd(".", [250], "die Nachricht");
    await conn.cmd("QUIT", [221]).catch(() => undefined);
    return { messageId, accepted, response: done.lines.join(" ") };
  } finally {
    conn.detach();
    conn.socket.on("error", () => undefined); // späte Fehler beim Abbau nicht als "unhandled" werfen
    conn.socket.destroy();
  }
}
