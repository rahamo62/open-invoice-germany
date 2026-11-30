import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

/** Gesundheitsprüfung für Docker/Nginx: antwortet 200, wenn die Datenbank erreichbar ist. */
export async function GET() {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return NextResponse.json({ status: "ok" });
  } catch {
    return NextResponse.json({ status: "db-unavailable" }, { status: 503 });
  }
}
