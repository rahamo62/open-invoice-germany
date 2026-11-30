/** Zweiter Anmeldeschritt: Code aus der Authenticator-App oder Wiederherstellungscode. */
import { NextResponse } from "next/server";
import { z } from "zod";
import { dbInternal } from "@/lib/db";
import { setSession, getPending2faUserId, clearPending2fa } from "@/lib/auth/server";
import { verifyTotp, consumeRecoveryCode } from "@/lib/auth/totp";
import { blockedFor, recordFailure, resetFailures, waitMessage, CODE_MAX_PER_ACCOUNT, CODE_WINDOW_MS } from "@/lib/auth/rate-limit";

export const runtime = "nodejs";

const schema = z.object({ code: z.string().min(6).max(20) });

export async function POST(req: Request) {
  const userId = await getPending2faUserId();
  if (!userId) {
    return NextResponse.json({ error: "Die Anmeldung ist abgelaufen. Bitte erneut mit Passwort anmelden.", restart: true }, { status: 401 });
  }
  const key = `2fa:${userId}`;
  const wait = blockedFor(key, CODE_MAX_PER_ACCOUNT);
  if (wait > 0) return NextResponse.json({ error: waitMessage(wait) }, { status: 429 });

  let code: string;
  try {
    code = schema.parse(await req.json()).code.trim();
  } catch {
    return NextResponse.json({ error: "Bitte den 6-stelligen Code eingeben." }, { status: 400 });
  }

  const user = await dbInternal.user.findUnique({ where: { id: userId } });
  if (!user?.totpSecret || !user.totpEnabledAt) {
    return NextResponse.json({ error: "2FA ist für dieses Konto nicht aktiv.", restart: true }, { status: 401 });
  }

  const counter = verifyTotp(user.totpSecret, code, user.totpLastCounter);
  if (counter !== null) {
    await dbInternal.user.update({ where: { id: user.id }, data: { totpLastCounter: counter } });
  } else {
    const remaining = consumeRecoveryCode(code, user.recoveryCodes);
    if (remaining === null) {
      recordFailure(key, CODE_WINDOW_MS);
      return NextResponse.json({ error: "Der Code ist falsch oder abgelaufen." }, { status: 401 });
    }
    await dbInternal.user.update({ where: { id: user.id }, data: { recoveryCodes: remaining } });
  }

  resetFailures(key);
  await clearPending2fa();
  await setSession(user.id, { mfa: true });
  return NextResponse.json({ ok: true });
}
