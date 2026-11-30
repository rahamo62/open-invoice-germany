"use client";

import Link from "next/link";
import { useRef, useState } from "react";

interface Row {
  name: string;
  type: string;
  city: string;
  email: string | null;
  issues: string[];
  duplicate: boolean;
}
interface Result {
  mode: "preview" | "import";
  total: number;
  toImport: number;
  duplicates: number;
  skippedInactive: number;
  ignoredColumns: string[];
  imported: number;
  rows: Row[];
}

export function CustomerImportForm() {
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);

  async function run(mode: "preview" | "import") {
    const file = fileRef.current?.files?.[0];
    if (!file) {
      setError("Bitte zuerst eine Datei auswählen.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.set("file", file);
      fd.set("mode", mode);
      const res = await fetch("/api/import/customers", { method: "POST", body: fd });
      const body = (await res.json()) as Result & { error?: string };
      if (!res.ok) {
        setError(body.error ?? "Import fehlgeschlagen.");
        setResult(null);
      } else setResult(body);
    } catch {
      setError("Verbindung fehlgeschlagen.");
    } finally {
      setBusy(false);
    }
  }

  const btn = "rounded-md px-4 py-2 text-sm font-medium disabled:opacity-60";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 bg-white p-4">
        <input
          ref={fileRef}
          type="file"
          accept=".xlsx,.csv,.txt"
          onChange={() => setResult(null)}
          className="text-sm"
        />
        <button type="button" disabled={busy} onClick={() => run("preview")} className={`${btn} bg-indigo-600 text-white hover:bg-indigo-700`}>
          {busy ? "Bitte warten…" : "Vorschau"}
        </button>
      </div>

      {error && <div className="rounded-md border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</div>}

      {result && result.mode === "import" && (
        <div className="flex items-center justify-between rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
          <span>{result.imported} Kunden importiert.</span>
          <Link href="/kunden" className="font-medium underline">
            Zur Kundenliste →
          </Link>
        </div>
      )}

      {result && result.mode === "preview" && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-slate-200 bg-white p-4 text-sm">
            <div className="text-slate-600">
              <strong className="text-slate-900">{result.toImport}</strong> neue Kunden
              {result.duplicates > 0 && <> · {result.duplicates} bereits vorhanden (werden übersprungen)</>}
              {result.skippedInactive > 0 && <> · {result.skippedInactive} inaktiv (übersprungen)</>}
              {result.ignoredColumns.length > 0 && <> · nicht verwendete Spalten: {result.ignoredColumns.join(", ")}</>}
            </div>
            <button
              type="button"
              disabled={busy || result.toImport === 0}
              onClick={() => run("import")}
              className={`${btn} bg-emerald-600 text-white hover:bg-emerald-700`}
            >
              {result.toImport} Kunden importieren
            </button>
          </div>
          <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">Name</th>
                  <th className="px-4 py-3">Typ</th>
                  <th className="px-4 py-3">Ort</th>
                  <th className="px-4 py-3">E-Mail</th>
                  <th className="px-4 py-3">Hinweise</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {result.rows.map((r, i) => (
                  <tr key={i} className={r.duplicate ? "bg-slate-50 text-slate-400" : ""}>
                    <td className="px-4 py-2 font-medium">{r.name}</td>
                    <td className="px-4 py-2">{r.type === "BUSINESS" ? "Firma" : "Person"}</td>
                    <td className="px-4 py-2">{r.city || "—"}</td>
                    <td className="px-4 py-2">{r.email ?? "—"}</td>
                    <td className="px-4 py-2 text-xs text-amber-700">{r.duplicate ? "bereits vorhanden" : r.issues.join("; ")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
