// POST /api/admin/inbox/[id] — actions on one inbox case (signed-in admin only).
//   { action: "reply", text }   send into that case's eBay conversation
//   { action: "buy_reply", text }   email the seller of a We buy submission
//   { action: "resolve" | "reopen" | "waiting" }
//   { action: "junk" | "not_junk" }   file as junk and filter its like / undo that
//   { action: "todo", title?, dueDate? }   add it to the To-Do app; the case stays put
//   { action: "quick_draft" }   write a reply into the box (sends nothing)
//   { action: "clear_draft" }
//   { action: "queue_reply", text }   approve a reply for the desk extension
//                                     (venues with no API); sends nothing itself
//   { action: "cancel_action" | "requeue_action" | "mark_sent", actionId }
//   { action: "offer_accept" | "offer_decline", offerId }   answer an eBay Best
//                                     Offer; accepting commits to the sale
//   { action: "offer_counter", offerId, price, note? }   counter it instead

import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { saveDraft, sendReply, setCaseState } from "@/lib/comms/cases";
import { quickDraft } from "@/lib/comms/quick-draft";
import { queueReply, settleAction } from "@/lib/comms/actions";
import { answerOffer, counterOffer, offerForCase } from "@/lib/comms/ebay-offers";
import { resolveJunkCases } from "@/lib/comms/email-ingest";
import { junkReady, markJunk, NOT_READY, unmarkJunk } from "@/lib/comms/junk";
import { sendToTodo } from "@/lib/comms/todo";
import { sendBuyReply } from "@/lib/buying/offers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!UUID.test(params.id)) return NextResponse.json({ error: "Bad id" }, { status: 400 });
  const who = session.user.email ?? "admin";
  const body = (await req.json().catch(() => null)) as { action?: string; text?: string; actionId?: string; offerId?: string; price?: string; note?: string; title?: string; dueDate?: string | null } | null;
  switch (body?.action) {
    case "reply": {
      const r = await sendReply(params.id, String(body.text ?? ""), who);
      return NextResponse.json(r, { status: r.ok ? 200 : 400 });
    }
    case "buy_reply": {
      const r = await sendBuyReply(params.id, String(body.text ?? ""), who);
      return NextResponse.json(r, { status: r.ok ? 200 : 400 });
    }
    case "todo": {
      const due = body.dueDate ? String(body.dueDate) : null;
      if (due && !/^\d{4}-\d{2}-\d{2}$/.test(due)) return NextResponse.json({ error: "Bad date" }, { status: 400 });
      const r = await sendToTodo(req.headers.get("x-vercel-oidc-token"), params.id, { title: String(body.title ?? ""), dueDate: due });
      return NextResponse.json(r, { status: r.ok ? 200 : 502 });
    }
    case "quick_draft": {
      const r = await quickDraft(params.id, who);
      return NextResponse.json(r, { status: r.ok ? 200 : 400 });
    }
    case "clear_draft": {
      const ok = await saveDraft(params.id, null, who);
      return NextResponse.json({ ok }, { status: ok ? 200 : 404 });
    }
    case "queue_reply": {
      const r = await queueReply(params.id, String(body.text ?? ""), who);
      return NextResponse.json(r, { status: r.ok ? 200 : 400 });
    }
    case "cancel_action":
    case "requeue_action":
    case "mark_sent": {
      const aid = String(body.actionId ?? "");
      if (!UUID.test(aid)) return NextResponse.json({ error: "Bad id" }, { status: 400 });
      const ok = await settleAction(aid, body.action === "cancel_action" ? "cancelled" : body.action === "requeue_action" ? "queued" : "sent", who);
      return NextResponse.json({ ok, ...(ok ? {} : { error: "That reply has already moved on; reload the page." }) }, { status: ok ? 200 : 409 });
    }
    case "offer_accept":
    case "offer_decline":
    case "offer_counter": {
      // Only the offer that belongs to this case.
      const offer = await offerForCase(params.id);
      if (!offer || offer.id !== body.offerId) return NextResponse.json({ error: "No such offer on this case." }, { status: 404 });
      const r = body.action === "offer_counter" ? await counterOffer(offer.id, body.price, String(body.note ?? ""), who) : await answerOffer(offer.id, body.action === "offer_accept" ? "accept" : "decline", who);
      return NextResponse.json(r, { status: r.ok ? 200 : 400 });
    }
    case "junk": {
      if (!(await junkReady())) return NextResponse.json({ error: NOT_READY }, { status: 503 });
      const r = await markJunk([params.id], who);
      if (!r.marked) return NextResponse.json({ error: "This one can't be marked as junk." }, { status: 400 });
      if (r.filters) await resolveJunkCases();
      return NextResponse.json({ ok: true, ...r });
    }
    case "not_junk": {
      if (!(await junkReady())) return NextResponse.json({ error: NOT_READY }, { status: 503 });
      const ok = await unmarkJunk(params.id, who);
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
