import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { sendInvoiceEmail, SendInvoiceError } from "@/domain/invoice/send";
import { splitAddressList } from "@/lib/mail/smtp";

export const runtime = "nodejs";

const bodySchema = z.object({
  to: z.string().min(1, "Bitte eine Empfängeradresse angeben.").max(1000),
  cc: z.string().max(1000).optional().default(""),
  subject: z.string().min(1, "Bitte einen Betreff angeben.").max(300),
  text: z.string().max(20000),
  format: z.enum(["ZUGFERD", "XRECHNUNG"]),
});

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  try {
    const body = bodySchema.parse(await req.json());
    const sent = await sendInvoiceEmail(id, {
      to: splitAddressList(body.to),
      cc: splitAddressList(body.cc),
      subject: body.subject,
      text: body.text,
      format: body.format,
    });
    revalidatePath(`/rechnungen/${id}`);
    revalidatePath("/rechnungen");
    return NextResponse.json({ ok: true, sent });
  } catch (e) {
    if (e instanceof z.ZodError) {
      return NextResponse.json({ error: e.issues.map((i) => i.message).join(" ") }, { status: 400 });
    }
    if (e instanceof SendInvoiceError) {
      return NextResponse.json({ error: e.message }, { status: 422 });
    }
    console.error("E-Mail-Versand:", e);
    return NextResponse.json({ error: "Versand fehlgeschlagen (siehe Logs der App)." }, { status: 500 });
  }
}
