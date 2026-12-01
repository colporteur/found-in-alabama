// POST /api/admin/inbox/buying — the We buy switch (WE-BUY-1) and the buying
// board's records (WE-BUY-2). Signed-in admin only; not on the connector.
//   { fia: { on }, tes: { on } }                       open or close each shop's form
//   { action: "deal", id, …fields }                    write down an offer, an agreed price,
//                                                      shipping, tracking, dates, a note, or a stage
//   { action: "payment", id, amount, method, paidOn, note }   record a payment Todd made
//   { action: "remove_payment", id, paymentId }
//   { action: "range", minPct, maxPct }               the share of resale value Todd pays (WE-BUY-4)
// Recording is bookkeeping: nothing here sends money, an offer or a message.

import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { saveBuySettings } from "@/lib/buying/offers";
import { addPayment, dealReady, removePayment, updateDeal } from "@/lib/buying/deal";
import { saveBuyRange } from "@/lib/buying/estimate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const who = session.user.email ?? "admin";
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  try {
    if (body?.action === "range") return NextResponse.json({ ok: true, range: await saveBuyRange(body) });
    if (body && typeof body.action === "string") {
      if (!(await dealReady())) return NextResponse.json({ ok: false, error: "Run npm run db:migrate first (migration 0068)." }, { status: 503 });
      const id = String(body.id ?? "");
      if (!UUID.test(id)) return NextResponse.json({ ok: false, error: "Bad id" }, { status: 400 });
      const { action: _action, id: _id, ...fields } = body;
      const r = body.action === "deal" ? await updateDeal(id, fields, who) : body.action === "payment" ? await addPayment(id, fields, who) : body.action === "remove_payment" ? await removePayment(id, String(body.paymentId ?? ""), who) : null;
      if (!r) return NextResponse.json({ ok: false, error: "Unknown action" }, { status: 400 });
      return NextResponse.json(r.ok ? { ok: true } : r, { status: r.ok ? 200 : 400 });
    }
    return NextResponse.json({ ok: true, settings: await saveBuySettings(body) });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message.slice(0, 200) : "That didn't save." }, { status: 500 });
  }
}
