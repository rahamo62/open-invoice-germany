"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

interface Props {
  invoiceId: string;
  defaultTo: string;
  defaultSubject: string;
  defaultText: string;
  defaultFormat: "ZUGFERD" | "XRECHNUNG";
  copyTo: string[];
  configured: boolean;
  alreadySent: boolean;
}

const input = "w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none";

export function SendEmailButton(p: Props) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [to, setTo] = useState(p.defaultTo);
  const [cc, setCc] = useState("");
  const [subject, setSubject] = useState(p.defaultSubject);
  const [text, setText] = useState(p.defaultText);
  const [format, setFormat] = useState(p.defaultFormat);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  async function send() {
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/invoices/${p.invoiceId}/email`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ to, cc, subject, text, format }),
    });
    const j = (await res.json().catch(() => ({}))) as { error?: string };
    setBusy(false);
    if (!res.ok) {
      setError(j.error ?? "Versand fehlgeschlagen.");
      return;
    }
    setOpen(false);
    setDone(`Gesendet an ${to}${p.copyTo.length ? ` (Kopie an ${p.copyTo.join(", ")})` : ""}.`);
    router.refresh();
  }

  if (!p.configured) {
    return (
      <span
        title="E-Mail-Versand ist nicht eingerichtet (SMTP_HOST / SMTP_FROM in der .env der Instanz)."
        className="cursor-not-allowed rounded-md border border-slate-200 bg-slate-50 px-3 py-1.5 text-sm font-medium text-slate-400"
      >
        Per E-Mail senden
      </span>
    );
  }

  return (
    <>
      <button
        onClick={() => {
          setOpen(true);
          setDone(null);
        }}
        className="rounded-md bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-emerald-700"
      >
        {p.alreadySent ? "Erneut per E-Mail senden" : "Per E-Mail senden"}
      </button>
      {done && <span className="self-center text-sm text-emerald-700">{done}</span>}

      {open && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/40 p-4 sm:p-10">
          <div className="w-full max-w-2xl space-y-4 rounded-lg bg-white p-6 shadow-xl">
            <h2 className="text-lg font-semibold text-slate-900">Rechnung per E-Mail senden</h2>

            {p.alreadySent && (
              <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                Dieser Beleg wurde bereits versendet. Er wird erneut verschickt.
              </div>
            )}

            <label className="block space-y-1 text-sm">
              <span className="font-medium text-slate-700">An</span>
              <input className={input} value={to} onChange={(e) => setTo(e.target.value)} placeholder="kunde@beispiel.de" />
              <span className="text-xs text-slate-500">Mehrere Adressen mit Komma trennen.</span>
            </label>
            <label className="block space-y-1 text-sm">
              <span className="font-medium text-slate-700">Cc (optional)</span>
              <input className={input} value={cc} onChange={(e) => setCc(e.target.value)} />
            </label>
            {p.copyTo.length > 0 && (
              <p className="text-xs text-slate-500">Kopie (Bcc) geht automatisch an: {p.copyTo.join(", ")}</p>
            )}
            <label className="block space-y-1 text-sm">
              <span className="font-medium text-slate-700">Betreff</span>
              <input className={input} value={subject} onChange={(e) => setSubject(e.target.value)} />
            </label>
            <label className="block space-y-1 text-sm">
              <span className="font-medium text-slate-700">Text</span>
              <textarea className={`${input} font-sans`} rows={12} value={text} onChange={(e) => setText(e.target.value)} />
            </label>

            <fieldset className="space-y-1 text-sm">
              <legend className="font-medium text-slate-700">Anhang</legend>
              <label className="flex items-center gap-2">
                <input type="radio" checked={format === "ZUGFERD"} onChange={() => setFormat("ZUGFERD")} />
                ZUGFeRD (PDF mit eingebetteter XML) – für Firmenkunden
              </label>
              <label className="flex items-center gap-2">
                <input type="radio" checked={format === "XRECHNUNG"} onChange={() => setFormat("XRECHNUNG")} />
                XRechnung (nur XML) – für Behörden mit Leitweg-ID
              </label>
            </fieldset>

            {error && (
              <div className="rounded-md border border-rose-200 bg-rose-50 p-3 text-sm whitespace-pre-line text-rose-800">{error}</div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => setOpen(false)}
                disabled={busy}
                className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Abbrechen
              </button>
              <button
                onClick={send}
                disabled={busy}
                className="rounded-md bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-60"
              >
                {busy ? "Wird gesendet …" : "Jetzt senden"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
