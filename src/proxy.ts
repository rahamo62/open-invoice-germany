import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, verifySession } from "@/lib/auth/session";

// Öffentlich erreichbar (ohne Anmeldung):
const PUBLIC_EXACT = new Set(["/"]);
// /api/cron ist nicht sessiongeschützt, sondern via CRON_SECRET in der Route.
const PUBLIC_PREFIXES = ["/login", "/setup", "/api/auth", "/api/cron", "/api/health", "/api/branding", "/lizenz"];

export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;

  if (PUBLIC_EXACT.has(pathname) || PUBLIC_PREFIXES.some((p) => pathname.startsWith(p))) {
    return NextResponse.next();
  }

  const session = await verifySession(req.cookies.get(SESSION_COOKIE)?.value);
  if (session) {
    // REQUIRE_2FA=true: ohne bestätigte Zwei-Faktor-Anmeldung nur die Einrichtungsseite erlauben
    const allowed2faSetup = pathname.startsWith("/einstellungen/sicherheit") || pathname.startsWith("/api/account/2fa");
    if (process.env.REQUIRE_2FA === "true" && !session.mfa && !allowed2faSetup) {
      if (pathname.startsWith("/api/")) {
        return NextResponse.json({ error: "Zwei-Faktor-Anmeldung erforderlich" }, { status: 403 });
      }
      const url = req.nextUrl.clone();
      url.pathname = "/einstellungen/sicherheit";
      url.search = "?pflicht=1";
      return NextResponse.redirect(url);
    }
    return NextResponse.next();
  }

  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Nicht angemeldet" }, { status: 401 });
  }

  const url = req.nextUrl.clone();
  url.pathname = "/login";
  url.searchParams.set("from", pathname);
  return NextResponse.redirect(url);
}

export const config = {
  // Alles außer Next-Interna und statischen Assets.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
