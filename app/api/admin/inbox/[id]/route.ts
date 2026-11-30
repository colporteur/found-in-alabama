// POST /api/admin/inbox/[id] — actions on one inbox case (signed-in admin only).
//   { action: "reply", text }   send into that case's eBay conversation
//   { action: "resolve" | "reopen" | "waiting" }
//   { action: "quick_draft" }   write a reply into the box (sends nothing)
//   { action: "clear_draft" }

import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { saveDraft, sendReply, setCaseState } from "@/lib/comms/cases";
import { quickDraft } from "@/lib/comms/quick-draft";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!UUID.test(params.id)) return NextResponse.json({ error: "Bad id" }, { status: 400 });
  const who = session.user.email ?? "admin";
  const body = (await req.json().catch(() => null)) as { action?: string; text?: string } | null;
  switch (body?.action) {
    case "reply": {
      const r = await sendReply(params.id, String(body.text ?? ""), who);
      return NextResponse.json(r, { status: r.ok ? 200 : 400 });
    }
    case "quick_draft": {
      const r = await quickDraft(params.id, who);
      return NextResponse.json(r, { status: r.ok ? 200 : 400 });
    }
    case "clear_draft": {
      const ok = await saveDraft(params.id, null, who);
      return NextResponse.json({ ok }, { status: ok ? 200 : 404 });
    }
    case "resolve":
    case "reopen":
    case "waiting": {
      const state = body.action === "resolve" ? "resolved" : body.action === "reopen" ? "needs_reply" : "waiting";
      const ok = await setCaseState(params.id, state, who);
      return NextResponse.json({ ok }, { status: ok ? 200 : 404 });
    }
    default:
      return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  }
}
