import { NextResponse } from "next/server";
import { z } from "zod";
import { dbInternal } from "@/lib/db";
import { verifyPassword } from "@/lib/auth/password";
import { setSession, setPending2fa, getClientIp } from "@/lib/auth/server";
import {
  blockedFor,
  recordFailure,
  resetFailures,
  waitMessage,
  LOGIN_MAX_PER_ACCOUNT,
  LOGIN_MAX_PER_IP,
  LOGIN_WINDOW_MS,
} from "@/lib/auth/rate-limit";

export const runtime = "nodejs";

const schema = z.object({ email: z.email(), password: z.string().min(1) });

export async function POST(req: Request) {
  try {
    const { email, password } = schema.parse(await req.json());
    const ipKey = `login-ip:${await getClientIp()}`;
    const accKey = `login-acc:${email.toLowerCase()}`;
    const wait = Math.max(blockedFor(ipKey, LOGIN_MAX_PER_IP), blockedFor(accKey, LOGIN_MAX_PER_ACCOUNT));
    if (wait > 0) return NextResponse.json({ error: waitMessage(wait) }, { status: 429 });

    const user = await dbInternal.user.findUnique({ where: { email } });
    if (!user || !verifyPassword(password, user.passwordHash)) {
      recordFailure(ipKey, LOGIN_WINDOW_MS);
      recordFailure(accKey, LOGIN_WINDOW_MS);
      console.warn(`Anmeldung fehlgeschlagen: ${email} von ${ipKey.slice(9)}`);
      return NextResponse.json({ error: "E-Mail oder Passwort ist falsch." }, { status: 401 });
    }
    resetFailures(accKey);

    if (user.totpEnabledAt && user.totpSecret) {
      // Passwort stimmt – jetzt noch der Code aus der Authenticator-App
      await setPending2fa(user.id);
      return NextResponse.json({ ok: true, twoFactor: true });
    }
    await setSession(user.id);
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof z.ZodError) {
      return NextResponse.json({ error: "Bitte E-Mail und Passwort eingeben." }, { status: 400 });
    }
    console.error("auth/login:", e);
    return NextResponse.json({ error: "Anmeldung fehlgeschlagen." }, { status: 400 });
  }
}
