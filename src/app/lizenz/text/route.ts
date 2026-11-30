/** Vollständiger Lizenztext (AGPL-3.0) als Text. */
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";

export const runtime = "nodejs";

export async function GET() {
  const file = path.join(process.cwd(), "LICENSE");
  if (!existsSync(file)) return Response.redirect("https://www.gnu.org/licenses/agpl-3.0.txt", 302);
  return new Response(readFileSync(file, "utf8"), { headers: { "content-type": "text/plain; charset=utf-8" } });
}
