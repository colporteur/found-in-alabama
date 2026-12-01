// POST /api/admin/inbox/ship-notes — the Standard Envelope note (COMMS-6d).
// Signed-in admin only: every send here is Todd pressing a button.
//   { action: "settings", mode, text, maxAgeDays }   save the setting and wording
//   { action: "send", id }                            send one waiting note
//   { action: "send_all" }                            send the waiting notes (10 at most)
//   { action: "skip", id } / { action: "restore", id }

import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { saveNoteSettings, sendNote, sendReady, setNoteStatus } from "@/lib/comms/ship-notes";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const who = session.user.email ?? "admin";
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  try {
    if (body?.action === "settings") {
      const r = await saveNoteSettings(body);
      return NextResponse.json(r, { status: r.ok ? 200 : 400 });
    }
    if (body?.action === "send") {
      const r = await sendNote(String(body.id ?? ""), who);
      return NextResponse.json(r, { status: r.ok ? 200 : 400 });
    }
    if (body?.action === "send_all") {
      const r = await sendReady(who);
      return NextResponse.json({ ok: !r.failed, ...r }, { status: 200 });
    }
    if (body?.action === "skip" || body?.action === "restore") {
      const ok = await setNoteStatus(String(body.id ?? ""), body.action === "skip" ? "skipped" : "ready");
      return NextResponse.json({ ok }, { status: ok ? 200 : 404 });
    }
    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (err) {
    // Most likely migration 0066 hasn't run on this database yet.
    return NextResponse.json({ error: err instanceof Error ? err.message.slice(0, 200) : "error" }, { status: 500 });
  }
}
