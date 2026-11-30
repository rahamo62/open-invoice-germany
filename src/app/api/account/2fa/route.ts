/**
 * 2FA in den Einstellungen verwalten (nur angemeldet, siehe proxy.ts).
 *   { action: "begin" }                 -> neues Secret + QR-Code (noch nicht aktiv)
 *   { action: "enable", code }          -> Code prüfen, 2FA aktivieren, Wiederherstellungscodes zurückgeben
 *   { action: "disable", code }         -> mit gültigem Code (oder Wiederherstellungscode) abschalten
 *   { action: "recovery", code }        -> neue Wiederherstellungscodes (alte werden ungültig)
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { dbInternal } from "@/lib/db";
import { getCurrentUserId, setSession } from "@/lib/auth/server";
import {
  generateTotpSecret,
  otpauthUri,
  qrSvg,
  verifyTotp,
  consumeRecoveryCode,
  generateRecoveryCodes,
} from "@/lib/auth/totp";
import { blockedFor, recordFailure, resetFailures, waitMessage, CODE_MAX_PER_ACCOUNT, CODE_WINDOW_MS } from "@/lib/auth/rate-limit";

export const runtime = "nodejs";

const schema = z.object({
  action: z.enum(["begin", "enable", "disable", "recovery"]),
  code: z.string().max(20).optional(),
});

export async function POST(req: Request) {
  const uid = await getCurrentUserId();
  if (!uid) return NextResponse.json({ error: "Nicht angemeldet" }, { status: 401 });
  const user = await dbInternal.user.findUnique({ where: { id: uid } });
  if (!user) return NextResponse.json({ error: "Konto nicht gefunden" }, { status: 404 });

  let body: z.infer<typeof schema>;
  try {
    body = schema.parse(await req.json());
  } catch {
    return NextResponse.json({ error: "Ungültige Anfrage" }, { status: 400 });
  }

  if (body.action === "begin") {
    if (user.totpEnabledAt) return NextResponse.json({ error: "2FA ist bereits aktiv." }, { status: 409 });
    const secret = generateTotpSecret();
    await dbInternal.user.update({ where: { id: uid }, data: { totpSecret: secret, totpLastCounter: null } });
    const org = await dbInternal.organization.findFirst({ select: { legalName: true } });
    const issuer = `OpenInvoice${org?.legalName ? ` (${org.legalName})` : ""}`.replace(/:/g, "");
    const uri = otpauthUri(issuer, user.email, secret);
    return NextResponse.json({ ok: true, secret: secret.replace(/(.{4})/g, "$1 ").trim(), qrSvg: qrSvg(uri) });
  }

  // Alle weiteren Aktionen brauchen einen Code – gebremst gegen Durchprobieren
  const key = `2fa-settings:${uid}`;
  const wait = blockedFor(key, CODE_MAX_PER_ACCOUNT);
  if (wait > 0) return NextResponse.json({ error: waitMessage(wait) }, { status: 429 });
  const code = (body.code ?? "").trim();
  if (!user.totpSecret) return NextResponse.json({ error: "Bitte die Einrichtung neu starten." }, { status: 400 });

  const fail = () => {
    recordFailure(key, CODE_WINDOW_MS);
    return NextResponse.json({ error: "Der Code ist falsch oder abgelaufen." }, { status: 400 });
  };

  if (body.action === "enable") {
    if (user.totpEnabledAt) return NextResponse.json({ error: "2FA ist bereits aktiv." }, { status: 409 });
    const counter = verifyTotp(user.totpSecret, code, user.totpLastCounter);
    if (counter === null) return fail();
    const { codes, hashesJson } = generateRecoveryCodes();
    await dbInternal.user.update({
      where: { id: uid },
      data: { totpEnabledAt: new Date(), totpLastCounter: counter, recoveryCodes: hashesJson },
    });
    resetFailures(key);
    await setSession(uid, { mfa: true });
    return NextResponse.json({ ok: true, recoveryCodes: codes });
  }

  if (!user.totpEnabledAt) return NextResponse.json({ error: "2FA ist nicht aktiv." }, { status: 400 });

  // disable / recovery: aktueller App-Code oder (bei disable) ein Wiederherstellungscode
  const counter = verifyTotp(user.totpSecret, code, user.totpLastCounter);
  let remaining: string | null = null;
  if (counter === null) {
    remaining = body.action === "disable" ? consumeRecoveryCode(code, user.recoveryCodes) : null;
    if (remaining === null) return fail();
  }
  resetFailures(key);

  if (body.action === "disable") {
    await dbInternal.user.update({
      where: { id: uid },
      data: { totpSecret: null, totpEnabledAt: null, totpLastCounter: null, recoveryCodes: null },
    });
    await setSession(uid);
    return NextResponse.json({ ok: true });
  }

  const { codes, hashesJson } = generateRecoveryCodes();
  await dbInternal.user.update({
    where: { id: uid },
    data: { recoveryCodes: hashesJson, ...(counter !== null ? { totpLastCounter: counter } : {}) },
  });
  return NextResponse.json({ ok: true, recoveryCodes: codes });
}
