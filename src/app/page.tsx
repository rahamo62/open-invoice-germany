import { redirect } from "next/navigation";

// Startseite: direkt zur Rechnungsübersicht. Ist niemand angemeldet,
// leitet der Proxy von dort weiter zur Anmeldung (und danach zurück).
export default function Home() {
  redirect("/rechnungen");
}
