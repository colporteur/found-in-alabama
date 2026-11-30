// /api/admin/inbox/offers — Todd's offer rule (Phase COMMS-5). Signed-in admin.
//   GET             the settings
//   POST { ... }    save them (mode, the three percentages, the day count)

import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { getOfferSettings, saveOfferSettings } from "@/lib/comms/ebay-offers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json({ ok: true, settings: await getOfferSettings() });
}

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Bad request" }, { status: 400 });
  return NextResponse.json({ ok: true, settings: await saveOfferSettings(body) });
}
