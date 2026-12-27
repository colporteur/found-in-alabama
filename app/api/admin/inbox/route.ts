// POST /api/admin/inbox — bulk actions on the inbox (signed-in admin only).
//   { action: "resolve_older", days }  sign-offs and long-waiting cases → Resolved
//   { action: "set_state", ids, state } move the ticked cases
//   { action: "junk", ids }            mark the ticked notices as junk and filter their like

import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { resolveOlderThan, setCasesState } from "@/lib/comms/cases";
import { resolveJunkCases } from "@/lib/comms/email-ingest";
import { junkReady, markJunk, NOT_READY } from "@/lib/comms/junk";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { action?: string; days?: number; ids?: unknown; state?: string } | null;
  if (body?.action === "set_state") {
    const state = body.state;
    if (state !== "needs_reply" && state !== "waiting" && state !== "resolved") return NextResponse.json({ error: "Bad state" }, { status: 400 });
    const ids = Array.isArray(body.ids) ? body.ids.filter((x): x is string => typeof x === "string") : [];
    const moved = await setCasesState(ids, state, session.user.email ?? "admin");
    return NextResponse.json({ ok: true, moved });
  }
  if (body?.action === "junk") {
    if (!(await junkReady())) return NextResponse.json({ error: NOT_READY }, { status: 503 });
    const ids = Array.isArray(body.ids) ? body.ids.filter((x): x is string => typeof x === "string") : [];
    const r = await markJunk(ids, session.user.email ?? "admin");
    // Others like them that are already waiting go too.
    const alsoCleared = r.filters ? await resolveJunkCases() : 0;
    return NextResponse.json({ ok: true, ...r, alsoCleared });
  }
  if (body?.action !== "resolve_older") return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  const days = Math.min(365, Math.max(1, Math.round(Number(body.days) || 7)));
  const r = await resolveOlderThan(days, session.user.email ?? "admin");
  return NextResponse.json({ ok: true, ...r });
}
