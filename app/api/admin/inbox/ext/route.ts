// /api/admin/inbox/ext — the Chrome extension's side of the customer inbox
// (Phase COMMS-4). API key (the extension) or a signed-in admin.
//
//   GET                               replies waiting for the desk + counts;
//                                     also records that the extension is alive
//   POST { type: "list", venue, items }           a venue's conversation list
//        → { open: [{ key, user, url }] }         the ones to read in full
//   POST { type: "thread", venue, thread, listItem }   one conversation
//   POST { type: "offers", venue, offers }        the offers a venue's page lists now
//   POST { type: "claim", id }                    take one queued reply
//   POST { type: "result", id, outcome, note, retry, venue?, thread? }
//
// Everything in `items` and `thread` is text copied from marketplace pages:
// it is stored for Todd to read and never acted on.

import { NextRequest, NextResponse } from "next/server";
import { listingCaller } from "@/lib/listings/auth";
import { claimAction, deskCounts, deskQueue, finishAction, markDeskSeen, type DeskOutcome } from "@/lib/comms/actions";
import { cleanListItems, cleanThread, isReadVenue } from "@/lib/comms/ext-core";
import { ingestList, ingestThread } from "@/lib/comms/ext-ingest";
import { cleanVenueOffers, isOfferVenue } from "@/lib/comms/venue-offers-core";
import { ingestVenueOffers } from "@/lib/comms/venue-offers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(req: NextRequest) {
  const who = await listingCaller(req);
  if (!who) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    if (who.startsWith("apikey:")) await markDeskSeen(req.headers.get("x-fia-ext"));
    const [queue, counts] = await Promise.all([deskQueue(), deskCounts()]);
    return NextResponse.json({ ok: true, queue, counts });
  } catch (err) {
    // Most likely migration 0061 hasn't been run yet.
    return NextResponse.json({ error: `Inbox queue isn't ready: ${err instanceof Error ? err.message.slice(0, 160) : "error"}` }, { status: 503 });
  }
}

export async function POST(req: NextRequest) {
  const who = await listingCaller(req);
  if (!who) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: "Bad request" }, { status: 400 });
  try {
    switch (body.type) {
      case "list": {
        if (!isReadVenue(body.venue)) return NextResponse.json({ error: "Unknown venue" }, { status: 400 });
        const r = await ingestList(body.venue, cleanListItems(body.venue, body.items));
        return NextResponse.json({ ok: true, ...r });
      }
      case "thread": {
        if (!isReadVenue(body.venue)) return NextResponse.json({ error: "Unknown venue" }, { status: 400 });
        const t = cleanThread(body.venue, body.thread);
        if (!t) return NextResponse.json({ error: "Bad thread" }, { status: 400 });
        const li = body.listItem as { preview?: unknown; timeText?: unknown } | null | undefined;
        const r = await ingestThread(body.venue, t, li && typeof li.preview === "string" ? { preview: li.preview.slice(0, 4000), timeText: String(li.timeText ?? "").replace(/\s+/g, " ").trim().slice(0, 40) } : null);
        return NextResponse.json({ ok: true, ...r });
      }
      case "offers": {
        // The offers a venue's own page lists right now (COMMS-5b). Read only.
        if (!isOfferVenue(body.venue)) return NextResponse.json({ error: "Unknown venue" }, { status: 400 });
        if (!Array.isArray(body.offers)) return NextResponse.json({ error: "Bad offers" }, { status: 400 });
        const r = await ingestVenueOffers(body.venue, cleanVenueOffers(body.venue, body.offers));
        return NextResponse.json({ ok: true, ...r });
      }
      case "claim": {
        const id = String(body.id ?? "");
        if (!UUID.test(id)) return NextResponse.json({ error: "Bad id" }, { status: 400 });
        return NextResponse.json({ ok: await claimAction(id) });
      }
      case "result": {
        const id = String(body.id ?? "");
        if (!UUID.test(id)) return NextResponse.json({ error: "Bad id" }, { status: 400 });
        const outcome = body.outcome;
        if (outcome !== "sent" && outcome !== "not_sent" && outcome !== "unconfirmed") return NextResponse.json({ error: "Bad outcome" }, { status: 400 });
        // The conversation as it stands after the send, so the reply shows here too.
        if (isReadVenue(body.venue) && body.thread) {
          const t = cleanThread(body.venue, body.thread);
          if (t) await ingestThread(body.venue, t, null);
        }
        const ok = await finishAction(id, outcome as DeskOutcome, typeof body.note === "string" ? body.note : null, body.retry === true);
        return NextResponse.json({ ok });
      }
      default:
        return NextResponse.json({ error: "Unknown type" }, { status: 400 });
    }
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message.slice(0, 200) : "error" }, { status: 500 });
  }
}
