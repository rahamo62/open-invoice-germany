import Link from "next/link";
import { CustomerImportForm } from "./CustomerImportForm";

export default function KundenImportPage() {
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold tracking-tight">Kunden importieren</h1>
        <Link href="/kunden" className="text-sm text-slate-500 hover:underline">
          ← Zur Kundenliste
        </Link>
      </div>
      <div className="rounded-md border border-slate-200 bg-white p-4 text-sm text-slate-600">
        <p>
          Lade eine Excel- (.xlsx) oder CSV-Datei hoch, zum Beispiel den Odoo-Export „Kontakte“. Erkannt werden Spalten wie
          Anzeigename/Name, Straße, PLZ, Stadt/Ort, Land, E-Mail, Telefon, USt-IdNr., „Ist ein Unternehmen“ und „Aktiv“.
          Du siehst zuerst eine Vorschau, gespeichert wird erst nach deiner Bestätigung. Kunden mit gleichem Namen werden
          übersprungen.
        </p>
        <p className="mt-2">
          Für Rechnungen braucht jeder Kunde eine vollständige Anschrift (§ 14 UStG). Fehlt sie in der Datei, wird der
          Kunde trotzdem angelegt und kann nach dem Ergänzen verwendet werden.
        </p>
      </div>
      <CustomerImportForm />
    </div>
  );
}
