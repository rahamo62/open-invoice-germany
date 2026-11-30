import Link from "next/link";
import { redirect } from "next/navigation";
import { dbInternal } from "@/lib/db";
import { getCurrentUserId } from "@/lib/auth/server";
import { remainingRecoveryCodes } from "@/lib/auth/totp";
import { TwoFactorSettings } from "@/components/TwoFactorSettings";
import { LogoutButton } from "@/components/LogoutButton";

export const dynamic = "force-dynamic";

export default async function SicherheitPage({ searchParams }: { searchParams: Promise<{ pflicht?: string }> }) {
  const { pflicht } = await searchParams;
  const uid = await getCurrentUserId();
  if (!uid) redirect("/login");
  const user = await dbInternal.user.findUnique({ where: { id: uid } });
  if (!user) redirect("/login");

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold tracking-tight">Sicherheit</h1>
        <Link href="/einstellungen" className="text-sm text-slate-600 underline hover:text-slate-900">
          Zurück zu den Stammdaten
        </Link>
      </div>

      {pflicht && !user.totpEnabledAt && (
        <div className="rounded-md border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          Für diese Instanz ist die Zwei-Faktor-Anmeldung vorgeschrieben. Bitte richte sie ein, um weiterarbeiten zu können.
        </div>
      )}

      {pflicht && user.totpEnabledAt && (
        <div className="flex items-center justify-between gap-4 rounded-md border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <span>2FA ist eingerichtet, diese Sitzung wurde aber noch ohne Code geöffnet. Bitte einmal ab- und neu anmelden.</span>
          <LogoutButton />
        </div>
      )}

      <TwoFactorSettings
        email={user.email}
        enabled={Boolean(user.totpEnabledAt)}
        enabledAt={user.totpEnabledAt ? new Intl.DateTimeFormat("de-DE").format(user.totpEnabledAt) : null}
        recoveryLeft={remainingRecoveryCodes(user.recoveryCodes)}
      />
    </div>
  );
}
