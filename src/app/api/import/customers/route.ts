import { dbInternal } from "@/lib/db";
import { getActiveOrg } from "@/lib/org";
import { readXlsx } from "@/lib/import/xlsx-lite";
import { parseCsv, decodeCsvBytes } from "@/lib/import/csv";
import { mapCustomerRows } from "@/lib/import/customers";

export const runtime = "nodejs";

const MAX_BYTES = 5 * 1024 * 1024;

function json(body: unknown, status = 200) {
  return Response.json(body, { status });
}

/** POST multipart: file (.xlsx/.csv), mode = "preview" | "import". Anmeldung erzwingt proxy.ts. */
export async function POST(req: Request) {
  try {
    const fd = await req.formData();
    const file = fd.get("file");
    const mode = fd.get("mode") === "import" ? "import" : "preview";
    if (!(file instanceof File) || file.size === 0) return json({ error: "Bitte eine Datei auswählen." }, 400);
    if (file.size > MAX_BYTES) return json({ error: "Datei ist größer als 5 MB." }, 400);

    const buf = Buffer.from(await file.arrayBuffer());
    const lower = file.name.toLowerCase();
    let table: string[][];
    if (lower.endsWith(".xlsx")) table = readXlsx(buf);
    else if (lower.endsWith(".csv") || lower.endsWith(".txt")) table = parseCsv(decodeCsvBytes(buf));
    else return json({ error: "Nur .xlsx oder .csv werden unterstützt." }, 400);

    const mapped = mapCustomerRows(table);
    if (mapped.fatal) return json({ error: mapped.fatal, ignoredColumns: mapped.ignoredColumns }, 400);

    const org = await getActiveOrg();
    const existing = await dbInternal.customer.findMany({ where: { orgId: org.id, isArchived: false }, select: { name: true } });
    const existingNames = new Set(existing.map((c) => c.name.trim().toLowerCase()));
    const rows = mapped.customers.map((c) => ({ ...c, duplicate: existingNames.has(c.name.trim().toLowerCase()) }));
    const fresh = rows.filter((r) => !r.duplicate);

    if (mode === "import") {
      await dbInternal.customer.createMany({
        data: fresh.map((c) => ({
          orgId: org.id,
          type: c.type,
          name: c.name,
          contactName: c.contactName,
          addressLine1: c.addressLine1,
          postalCode: c.postalCode,
          city: c.city,
          countryCode: c.countryCode,
          email: c.email,
          phone: c.phone,
          vatId: c.vatId,
        })),
      });
    }

    return json({
      mode,
      total: rows.length,
      toImport: fresh.length,
      duplicates: rows.length - fresh.length,
      skippedInactive: mapped.skippedInactive,
      ignoredColumns: mapped.ignoredColumns,
      imported: mode === "import" ? fresh.length : 0,
      rows: rows.slice(0, 300),
    });
  } catch (e) {
    console.error("import/customers:", e);
    const msg = e instanceof Error ? e.message : "Import fehlgeschlagen.";
    return json({ error: msg }, 400);
  }
}
