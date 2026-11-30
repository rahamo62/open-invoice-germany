import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";
import { getCurrentUserId } from "@/lib/auth/server";
import { LogoutButton } from "@/components/LogoutButton";
import { dbInternal } from "@/lib/db";
import { getAppBranding } from "@/lib/app-branding";

export async function generateMetadata(): Promise<Metadata> {
  const org = await dbInternal.organization.findFirst({ select: { legalName: true } }).catch(() => null);
  return {
    title: `Rechnungen · ${org?.legalName ?? getAppBranding().providerName}`,
    description: "Rechnungsprogramm mit E-Rechnung (XRechnung/ZUGFeRD)",
  };
}

function initials(name: string): string {
  const parts = name.split(/\s+/).filter((w) => /^[A-Za-zÄÖÜäöü]/.test(w));
  return (parts.length > 1 ? parts[0][0] + parts[1][0] : name.slice(0, 2)).toUpperCase();
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const authed = Boolean(await getCurrentUserId());
  const brand = getAppBranding();
  const org = await dbInternal.organization.findFirst({ select: { legalName: true } }).catch(() => null);
  const appName = org?.legalName ?? brand.providerName;

  return (
    <html lang="de" style={{ "--brand": brand.accent } as React.CSSProperties}>
      <body className="min-h-screen bg-slate-50 text-slate-900 antialiased">
        <header className="border-b border-slate-200 bg-white">
          <div className="mx-auto flex max-w-5xl items-center justify-between px-6 py-4">
            <Link href="/" className="flex items-center gap-3 font-semibold tracking-tight">
              {brand.hasLogo ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src="/api/branding/logo" alt={appName} className="h-8 w-auto max-w-[180px] object-contain" />
              ) : (
                <span className="grid h-8 w-8 place-items-center rounded-md bg-indigo-600 text-sm font-bold text-white">
                  {initials(appName)}
                </span>
              )}
              <span className="flex flex-col leading-tight">
                <span>{appName}</span>
                <span className="text-xs font-normal text-slate-400">Rechnungen</span>
              </span>
            </Link>
            {authed && (
              <nav className="flex items-center gap-4 text-sm sm:gap-5">
                <Link href="/rechnungen" className="text-slate-600 hover:text-slate-900">
                  Rechnungen
                </Link>
                <Link href="/kunden" className="hidden text-slate-600 hover:text-slate-900 sm:inline">
                  Kunden
                </Link>
                <Link href="/produkte" className="hidden text-slate-600 hover:text-slate-900 sm:inline">
                  Produkte
                </Link>
                <Link href="/dokumente" className="hidden text-slate-600 hover:text-slate-900 sm:inline">
                  Dokumente
                </Link>
                <Link href="/abos" className="hidden text-slate-600 hover:text-slate-900 sm:inline">
                  Abos
                </Link>
                <Link href="/einstellungen" className="text-slate-600 hover:text-slate-900">
                  Einstellungen
                </Link>
                <Link
                  href="/rechnungen/neu"
                  className="rounded-md bg-indigo-600 px-3 py-1.5 font-medium text-white hover:bg-indigo-700"
                >
                  Neue Rechnung
                </Link>
                <LogoutButton />
              </nav>
            )}
          </div>
        </header>
        <main className="mx-auto max-w-5xl px-6 py-10">{children}</main>
        <footer className="mx-auto max-w-5xl px-6 py-10 text-xs text-slate-400">
          {brand.providerUrl ? (
            <a href={brand.providerUrl} target="_blank" rel="noopener noreferrer" className="hover:text-slate-600">
              {brand.providerName}
            </a>
          ) : (
            brand.providerName
          )}{" "}
          {brand.providerTagline && `· ${brand.providerTagline} `}· Basierend auf OpenInvoice Germany ·{" "}
          <Link href="/lizenz" className="underline hover:text-slate-600">
            Lizenz &amp; Quellcode
          </Link>
        </footer>
      </body>
    </html>
  );
}
