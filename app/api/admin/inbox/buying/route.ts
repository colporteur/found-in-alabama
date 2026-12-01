// POST /api/admin/inbox/buying — the We buy switch (WE-BUY-1). Signed-in admin only.
//   { fia: { on }, tes: { on } }   open or close each shop's form

import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { saveBuySettings } from "@/lib/buying/offers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await req.json().catch(() => null);
  try {
    return NextResponse.json({ ok: true, settings: await saveBuySettings(body) });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message.slice(0, 200) : "That didn't save." }, { status: 500 });
  }
}
