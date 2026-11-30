"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

interface Props {
  email: string;
  enabled: boolean;
  enabledAt: string | null;
  recoveryLeft: number;
}

const input = "rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none";
const btn = "rounded-md px-4 py-2 text-sm font-medium disabled:opacity-60";

async function call(body: object) {
  const res = await fetch("/api/account/2fa", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const j = (await res.json().catch(() => ({}))) as {
    error?: string;
    secret?: string;
    qrSvg?: string;
    recoveryCodes?: string[];
  };
  return { ok: res.ok, ...j };
}

export function TwoFactorSettings(p: Props) {
  const router = useRouter();
  const [setup, setSetup] = useState<{ secret: string; qrSvg: string } | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [code, setCode] = useState("");
  const [mode, setMode] = useState<"none" | "disable" | "recovery">("none");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(body: object, onOk: (r: Awaited<ReturnType<typeof call>>) => void) {
    setBusy(true);
    setError(null);
    const r = await call(body);
    setBusy(false);
    if (!r.ok) {
      setError(r.error ?? "Fehler");
      return;
    }
    setCode("");
    onOk(r);
  }

  const errorBox = error && <div className="rounded-md border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</div>;

  // Wiederherstellungscodes einmalig anzeigen
  if (codes) {
    return (
      <section className="space-y-4 rounded-lg border border-emerald-200 bg-white p-6">
        <h2 className="text-lg font-semibold text-emerald-800">Wiederherstellungscodes</h2>
        <p className="text-sm text-slate-700">
          Falls dein Handy verloren geht, kommst du mit einem dieser Codes noch einmal hinein (jeder Code gilt nur einmal).
          <strong> Bitte jetzt sicher aufbewahren</strong> (z. B. in Vaultwarden oder ausgedruckt) – sie werden nur dieses eine Mal angezeigt.
        </p>
        <div className="grid grid-cols-2 gap-2 rounded-md bg-slate-50 p-4 font-mono text-base sm:grid-cols-4">
          {codes.map((c) => (
            <span key={c}>{c}</span>
          ))}
        </div>
        <div className="flex gap-2">
          <button
            className={`${btn} border border-slate-300 bg-white text-slate-700 hover:bg-slate-50`}
            onClick={() => navigator.clipboard?.writeText(codes.join("\n"))}
          >
            Kopieren
          </button>
          <button
            className={`${btn} bg-indigo-600 text-white hover:bg-indigo-700`}
            onClick={() => {
              setCodes(null);
              setSetup(null);
              router.refresh();
            }}
          >
            Ich habe die Codes gesichert
          </button>
        </div>
      </section>
    );
  }

  if (!p.enabled) {
    return (
      <section className="space-y-4 rounded-lg border border-slate-200 bg-white p-6">
        <h2 className="text-lg font-semibold">Zwei-Faktor-Anmeldung</h2>
        {!setup ? (
          <>
            <p className="text-sm text-slate-600">
              Status: <strong className="text-rose-700">nicht aktiv</strong>. Mit 2FA brauchst du beim Anmelden zusätzlich zum Passwort
              einen Code aus einer Authenticator-App (z. B. Duo Mobile, Microsoft Authenticator, Google Authenticator, Aegis, 2FAS).
            </p>
            {errorBox}
            <button
              disabled={busy}
              onClick={() => run({ action: "begin" }, (r) => setSetup({ secret: r.secret!, qrSvg: r.qrSvg! }))}
              className={`${btn} bg-indigo-600 text-white hover:bg-indigo-700`}
            >
              2FA einrichten
            </button>
          </>
        ) : (
          <>
            <ol className="list-decimal space-y-1 pl-5 text-sm text-slate-700">
              <li>Authenticator-App öffnen und „Konto hinzufügen“ / „QR-Code scannen“ wählen.</li>
              <li>Diesen QR-Code scannen.</li>
              <li>Den angezeigten 6-stelligen Code unten eingeben.</li>
            </ol>
            <div className="flex flex-wrap items-start gap-6">
              <div className="h-52 w-52 rounded border border-slate-200 [&>svg]:h-full [&>svg]:w-full" dangerouslySetInnerHTML={{ __html: setup.qrSvg }} />
              <div className="space-y-1 text-sm text-slate-600">
                <p>QR-Code geht nicht? Schlüssel von Hand eingeben:</p>
                <p className="font-mono text-base text-slate-900">{setup.secret}</p>
                <p className="text-xs">Konto: {p.email} · Typ: zeitbasiert (TOTP)</p>
              </div>
            </div>
            {errorBox}
            <form
              className="flex flex-wrap gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                run({ action: "enable", code }, (r) => setCodes(r.recoveryCodes ?? []));
              }}
            >
              <input
                className={`${input} w-40 text-center font-mono tracking-widest`}
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="123456"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                required
              />
              <button disabled={busy} className={`${btn} bg-emerald-600 text-white hover:bg-emerald-700`}>
                Bestätigen und aktivieren
              </button>
              <button type="button" onClick={() => setSetup(null)} className={`${btn} text-slate-600 underline`}>
                Abbrechen
              </button>
            </form>
          </>
        )}
      </section>
    );
  }

  return (
    <section className="space-y-4 rounded-lg border border-slate-200 bg-white p-6">
      <h2 className="text-lg font-semibold">Zwei-Faktor-Anmeldung</h2>
      <p className="text-sm text-slate-600">
        Status: <strong className="text-emerald-700">aktiv</strong>
        {p.enabledAt && ` seit ${p.enabledAt}`} · Wiederherstellungscodes übrig: <strong>{p.recoveryLeft}</strong>
        {p.recoveryLeft <= 2 && <span className="text-amber-700"> – bitte neue erzeugen</span>}
      </p>

      {mode === "none" ? (
        <div className="flex flex-wrap gap-2">
          <button onClick={() => setMode("recovery")} className={`${btn} border border-slate-300 bg-white text-slate-700 hover:bg-slate-50`}>
            Neue Wiederherstellungscodes
          </button>
          <button onClick={() => setMode("disable")} className={`${btn} border border-rose-300 bg-white text-rose-700 hover:bg-rose-50`}>
            2FA abschalten
          </button>
        </div>
      ) : (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (mode === "disable") {
              run({ action: "disable", code }, () => {
                setMode("none");
                router.refresh();
              });
            } else {
              run({ action: "recovery", code }, (r) => {
                setMode("none");
                setCodes(r.recoveryCodes ?? []);
              });
            }
          }}
        >
          <p className="text-sm text-slate-700">
            {mode === "disable"
              ? "Zum Abschalten bitte einen aktuellen Code aus der App (oder einen Wiederherstellungscode) eingeben."
              : "Bitte einen aktuellen Code aus der App eingeben. Die bisherigen Wiederherstellungscodes werden ungültig."}
          </p>
          {errorBox}
          <div className="flex flex-wrap gap-2">
            <input
              className={`${input} w-40 text-center font-mono tracking-widest`}
              autoComplete="one-time-code"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              required
            />
            <button disabled={busy} className={`${btn} ${mode === "disable" ? "bg-rose-600 hover:bg-rose-700" : "bg-indigo-600 hover:bg-indigo-700"} text-white`}>
              {mode === "disable" ? "2FA abschalten" : "Neue Codes erzeugen"}
            </button>
            <button type="button" onClick={() => { setMode("none"); setError(null); }} className={`${btn} text-slate-600 underline`}>
              Abbrechen
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
