// POST /api/admin/inbox/problems — Todd's own marks on the problem report
// (Phase COMMS-6c). Signed-in admin. Bookkeeping only: nothing is sent to a
// buyer or a marketplace.
//   { action: "mark", kind, id? | caseId?, orderId? }   say (or correct) what went wrong
//   { action: "dismiss", id, dismissed? }               not a problem / put it back
//   { action: "refund", orderId, amount, kind?, caseId? }   note a refund sent on the marketplace

import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { dismissProblem, markProblem, recordRefund } from "@/lib/comms/problems";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  try {
    if (body?.action === "mark") {
      const r = await markProblem({ id: body.id, caseId: body.caseId, orderId: body.orderId, kind: body.kind });
      return NextResponse.json(r, { status: r.ok ? 200 : 400 });
    }
    if (body?.action === "refund") {
      // Records a refund Todd already sent on the marketplace. Nothing is refunded from here.
      const r = await recordRefund({ caseId: body.caseId, orderId: body.orderId, amount: body.amount, kind: body.kind });
      return NextResponse.json(r, { status: r.ok ? 200 : 400 });
    }
    if (body?.action === "dismiss") {
      const ok = await dismissProblem(body.id, body.dismissed !== false);
      return NextResponse.json({ ok }, { status: ok ? 200 : 404 });
    }
    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (err) {
    // Most likely migration 0065 hasn't run on this database yet.
    return NextResponse.json({ error: err instanceof Error ? err.message.slice(0, 200) : "error" }, { status: 500 });
  }
}
