// GET /api/cron/sold, hourly: record newly sold pieces for the category pages
// and keep a copy of their photos (lib/shop/sold.ts). Does nothing until
// migration 0080 has run.
import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { syncSold } from "@/lib/shop/sold";

export const runtime = "nodejs";
export const maxDuration = 300;
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const ok = (secret && req.headers.get("authorization") === `Bearer ${secret}`) || !!(await auth())?.user;
  if (!ok) return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  return NextResponse.json({ ok: true, ...(await syncSold(200_000)) });
}
