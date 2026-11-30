import Link from "next/link";
import { dbInternal } from "@/lib/db";
import { OrganizationForm } from "@/components/forms/OrganizationForm";

export const dynamic = "force-dynamic";

export default async function EinstellungenPage({ searchParams }: { searchParams: Promise<{ saved?: string }> }) {
  const { saved } = await searchParams;
  const org = await dbInternal.organization.findFirst();

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold tracking-tight">Stammdaten</h1>
        <Link href="/einstellungen/sicherheit" className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50">
          Sicherheit / 2FA
        </Link>
      </div>

      {saved && (
        <div className="flex items-center justify-between rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
          <span>Gespeichert.</span>
          <Link href="/kunden/neu" className="font-medium underline">
            Weiter: ersten Kunden anlegen →
          </Link>
        </div>
      )}

      {!org && (
        <div className="rounded-md border border-indigo-200 bg-indigo-50 p-4 text-sm text-indigo-900">
          <strong>Willkommen!</strong> Lege zuerst dein Unternehmen an — diese Angaben erscheinen als Absender und
          Pflichtangaben auf jeder Rechnung (§ 14 UStG).
        </div>
      )}

      <OrganizationForm org={org} />
    </div>
  );
}
