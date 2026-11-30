/** Logo der Instanz für die Kopfzeile (öffentlich, auch auf der Anmeldeseite). */
import { readFileSync } from "node:fs";
import { loadBranding } from "@/lib/pdf/branding";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const { logoPath } = loadBranding();
  if (!logoPath) return new Response("Kein Logo", { status: 404 });
  const data = readFileSync(logoPath);
  const type = /\.jpe?g$/i.test(logoPath) ? "image/jpeg" : "image/png";
  return new Response(new Uint8Array(data), {
    headers: { "content-type": type, "cache-control": "public, max-age=3600" },
  });
}
