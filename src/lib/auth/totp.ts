/**
 * Zwei-Faktor-Anmeldung per TOTP (RFC 6238, HMAC-SHA1, 30 s, 6 Stellen).
 * Kompatibel mit allen gängigen Authenticator-Apps (Duo Mobile, Microsoft/Google
 * Authenticator, Aegis, 2FAS, Bitwarden, ...). Keine externe Abhängigkeit.
 */
import { createHmac, createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { qrcodegen } from "@/lib/pdf/vendor/qrcodegen";

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export const TOTP_STEP_SECONDS = 30;
const DIGITS = 6;

export function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(s: string): Buffer {
  const clean = s.toUpperCase().replace(/[\s=-]/g, "");
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const idx = B32.indexOf(ch);
    if (idx < 0) throw new Error("Ungültiges Base32-Zeichen");
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/** Neues zufälliges Secret (160 Bit, wie von RFC 4226 empfohlen). */
export function generateTotpSecret(): string {
  return base32Encode(randomBytes(20));
}

/** HOTP-Wert (RFC 4226) für einen Zähler. */
export function hotp(secret: Buffer, counter: number, digits = DIGITS): string {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const h = createHmac("sha1", secret).update(msg).digest();
  const off = h[h.length - 1] & 0x0f;
  const bin = ((h[off] & 0x7f) << 24) | (h[off + 1] << 16) | (h[off + 2] << 8) | h[off + 3];
  return String(bin % 10 ** digits).padStart(digits, "0");
}

export function currentCounter(nowMs = Date.now()): number {
  return Math.floor(nowMs / 1000 / TOTP_STEP_SECONDS);
}

/**
 * Prüft einen Code mit ±1 Zeitschritt Toleranz (Uhrabweichung).
 * Gibt den passenden Zähler zurück (zum Speichern als "zuletzt benutzt") oder null.
 * Codes mit Zähler <= lastCounter werden abgelehnt (kein zweimaliges Verwenden).
 */
export function verifyTotp(secretB32: string, code: string, lastCounter: number | null, nowMs = Date.now()): number | null {
  const digits = code.replace(/\s+/g, "");
  if (!/^\d{6}$/.test(digits)) return null;
  const secret = base32Decode(secretB32);
  const now = currentCounter(nowMs);
  for (const c of [now - 1, now, now + 1]) {
    if (lastCounter !== null && c <= lastCounter) continue;
    const expected = hotp(secret, c);
    if (timingSafeEqual(Buffer.from(expected), Buffer.from(digits))) return c;
  }
  return null;
}

/** otpauth://-Link für den QR-Code der Authenticator-App. */
export function otpauthUri(issuer: string, account: string, secretB32: string): string {
  const label = encodeURIComponent(`${issuer}:${account}`);
  const params = new URLSearchParams({
    secret: secretB32,
    issuer,
    algorithm: "SHA1",
    digits: String(DIGITS),
    period: String(TOTP_STEP_SECONDS),
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}

/** QR-Code als SVG (für die Einrichtungsseite). */
export function qrSvg(text: string, moduleSize = 5, quiet = 4): string {
  const qr = qrcodegen.QrCode.encodeText(text, qrcodegen.QrCode.Ecc.MEDIUM);
  const size = (qr.size + quiet * 2) * moduleSize;
  let path = "";
  for (let y = 0; y < qr.size; y++) {
    for (let x = 0; x < qr.size; x++) {
      if (qr.getModule(x, y)) path += `M${(x + quiet) * moduleSize},${(y + quiet) * moduleSize}h${moduleSize}v${moduleSize}h-${moduleSize}z`;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path d="${path}" fill="#000"/></svg>`;
}

// ───────────────────── Wiederherstellungscodes ─────────────────────

const RC_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789"; // ohne verwechselbare Zeichen

const hashRecovery = (code: string) =>
  createHash("sha256").update(code.toLowerCase().replace(/[^a-z0-9]/g, "")).digest("hex");

/** Erzeugt 8 Codes (z. B. "k7m2-x9pq"); gespeichert werden nur die Hashes. */
export function generateRecoveryCodes(count = 8): { codes: string[]; hashesJson: string } {
  const codes = Array.from({ length: count }, () => {
    let s = "";
    for (let i = 0; i < 8; i++) s += RC_ALPHABET[randomInt(RC_ALPHABET.length)];
    return `${s.slice(0, 4)}-${s.slice(4)}`;
  });
  return { codes, hashesJson: JSON.stringify(codes.map(hashRecovery)) };
}

/** Prüft einen Wiederherstellungscode; gibt bei Erfolg die verbleibenden Hashes zurück (Code ist verbraucht). */
export function consumeRecoveryCode(code: string, hashesJson: string | null): string | null {
  if (!hashesJson) return null;
  const normalized = code.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (normalized.length !== 8) return null;
  let hashes: string[];
  try {
    hashes = JSON.parse(hashesJson) as string[];
  } catch {
    return null;
  }
  const h = hashRecovery(normalized);
  const idx = hashes.findIndex((x) => x.length === h.length && timingSafeEqual(Buffer.from(x), Buffer.from(h)));
  if (idx < 0) return null;
  hashes.splice(idx, 1);
  return JSON.stringify(hashes);
}

export function remainingRecoveryCodes(hashesJson: string | null): number {
  try {
    return hashesJson ? (JSON.parse(hashesJson) as string[]).length : 0;
  } catch {
    return 0;
  }
}
