// POST /api/admin/inbox/claims — shipping-protection claims (Phase COMMS-6b).
// Signed-in admin. Records and updates; files nothing anywhere.
//   { action: "open", orderId, caseId?, reason: "lost" | "damaged" }
//   { action: "update", id, status?, claimRef?, paidAmount?, note?, amount? }

import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { openClaim, updateClaim } from "@/lib/comms/claims";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const who = session.user.email ?? "admin";
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  try {
    if (body?.action === "open") {
      const r = await openClaim(String(body.orderId ?? ""), body.caseId ? String(body.caseId) : null, body.reason === "damaged" ? "damaged" : "lost", who);
      return NextResponse.json(r, { status: r.ok ? 200 : 400 });
    }
    if (body?.action === "update") {
      const ok = await updateClaim(String(body.id ?? ""), { status: body.status, claimRef: body.claimRef, paidAmount: body.paidAmount, note: body.note, amount: body.amount }, who);
      return NextResponse.json({ ok }, { status: ok ? 200 : 404 });
    }
    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message.slice(0, 200) : "error" }, { status: 500 });
  }
}
