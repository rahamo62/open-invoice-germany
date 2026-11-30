/** Server-seitige Session-Helfer (Cookies via next/headers — Node-Runtime). */
import { cookies, headers } from "next/headers";
import {
  SESSION_COOKIE,
  SESSION_MAX_AGE,
  PENDING_2FA_COOKIE,
  PENDING_2FA_MAX_AGE,
  createSessionToken,
  createPending2faToken,
  verifyPending2faToken,
  verifySessionToken,
} from "./session";

export async function getCurrentUserId(): Promise<string | null> {
  const store = await cookies();
  return verifySessionToken(store.get(SESSION_COOKIE)?.value);
}

/**
 * Secure-Cookie nur, wenn die Verbindung wirklich HTTPS ist. Hinter dem Nginx der OPNsense
 * kommt das über X-Forwarded-Proto an. Bei direktem HTTP-Zugriff (Test per IP:Port) würde der
 * Browser ein Secure-Cookie verwerfen und die Anmeldung scheinbar "hängen". Override: COOKIE_SECURE=true|false.
 */
async function useSecureCookie(): Promise<boolean> {
  const forced = process.env.COOKIE_SECURE;
  if (forced === "true") return true;
  if (forced === "false") return false;
  const proto = (await headers()).get("x-forwarded-proto");
  return proto?.split(",")[0].trim() === "https";
}

export async function setSession(userId: string, opts: { mfa?: boolean } = {}): Promise<void> {
  const token = await createSessionToken(userId, opts);
  const store = await cookies();
  store.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: await useSecureCookie(),
    path: "/",
    maxAge: SESSION_MAX_AGE,
  });
}

export async function clearSession(): Promise<void> {
  const store = await cookies();
  store.set(SESSION_COOKIE, "", { httpOnly: true, path: "/", maxAge: 0 });
}

/** Passwort war richtig, 2FA-Code fehlt noch: kurzlebiges Zwischen-Cookie setzen. */
export async function setPending2fa(userId: string): Promise<void> {
  const store = await cookies();
  store.set(PENDING_2FA_COOKIE, await createPending2faToken(userId), {
    httpOnly: true,
    sameSite: "strict",
    secure: await useSecureCookie(),
    path: "/api/auth",
    maxAge: PENDING_2FA_MAX_AGE,
  });
}

export async function getPending2faUserId(): Promise<string | null> {
  const store = await cookies();
  return verifyPending2faToken(store.get(PENDING_2FA_COOKIE)?.value);
}

export async function clearPending2fa(): Promise<void> {
  const store = await cookies();
  store.set(PENDING_2FA_COOKIE, "", { httpOnly: true, path: "/api/auth", maxAge: 0 });
}

/** IP des Aufrufers (hinter dem Nginx der OPNsense aus X-Real-IP / X-Forwarded-For). */
export async function getClientIp(): Promise<string> {
  const h = await headers();
  return h.get("x-real-ip")?.trim() || h.get("x-forwarded-for")?.split(",")[0].trim() || "unbekannt";
}
