import { getAppBranding } from "@/lib/app-branding";

export const dynamic = "force-dynamic";

export default function LizenzPage() {
  const b = getAppBranding();
  return (
    <div className="max-w-3xl space-y-6 text-sm leading-relaxed text-slate-700">
      <h1 className="text-2xl font-bold tracking-tight text-slate-900">Lizenz &amp; Quellcode</h1>

      <section className="space-y-2">
        <p>
          Dieses Rechnungsprogramm wird von <strong>{b.providerName}</strong> betrieben und betreut. Es basiert auf{" "}
          <a className="underline" href="https://github.com/automationsmanufaktur-labs/open-invoice-germany" target="_blank" rel="noopener noreferrer">
            OpenInvoice Germany
          </a>{" "}
          © AutomationsManufaktur, Bardowick, und Mitwirkende.
        </p>
        <p>
          Die vorliegende Fassung wurde von {b.providerName} geändert und erweitert (u. a. Rechnungslayout, E-Mail-Versand,
          Zwei-Faktor-Anmeldung, Betrieb und Datensicherung). Original und geänderte Fassung stehen unter der{" "}
          <strong>GNU Affero General Public License, Version 3 (AGPL-3.0)</strong>.
        </p>
      </section>

      <section className="space-y-2 rounded-lg border border-slate-200 bg-white p-5">
        <h2 className="font-semibold text-slate-900">Quellcode</h2>
        {b.sourceUrl ? (
          <p>
            Den vollständigen Quellcode dieser Fassung erhalten Sie hier:{" "}
            <a className="break-all font-medium text-indigo-600 underline" href={b.sourceUrl} target="_blank" rel="noopener noreferrer">
              {b.sourceUrl}
            </a>
          </p>
        ) : (
          <p>
            Den vollständigen Quellcode dieser Fassung erhalten Sie auf Anfrage
            {b.providerEmail && (
              <>
                {" "}unter <a className="font-medium text-indigo-600 underline" href={`mailto:${b.providerEmail}`}>{b.providerEmail}</a>
              </>
            )}
            .
          </p>
        )}
        <p>
          Sie dürfen das Programm nach den Bedingungen der AGPL-3.0 nutzen, weitergeben und verändern.{" "}
          <a className="underline" href="/lizenz/text" target="_blank">
            Vollständiger Lizenztext
          </a>
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="font-semibold text-slate-900">Gewährleistung</h2>
        <p>
          Das Programm wird ohne jede Gewährleistung bereitgestellt, soweit gesetzlich zulässig (Abschnitte 15 und 16 der
          AGPL-3.0). Davon unberührt bleiben Vereinbarungen, die Sie mit {b.providerName} über Betrieb und Betreuung getroffen
          haben. Das Programm ersetzt keine Steuer- oder Rechtsberatung.
        </p>
      </section>
    </div>
  );
}
