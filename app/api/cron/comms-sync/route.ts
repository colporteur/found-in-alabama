// GET /api/cron/comms-sync — Phase COMMS-1. Pulls eBay buyer conversations
// and eBay's own notices into the customer inbox (lib/comms/sync.ts).
// Read-only against eBay except for accepting Best Offers that Todd's rule
// allows (lib/comms/ebay-offers.ts, COMMS-5). No-ops (configured:false) until the eBay
// connection has been re-authorized with the messaging scope.

import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { syncEbayMessages } from "@/lib/comms/sync";
import { ingestCommsEmails } from "@/lib/comms/email-ingest";
import { syncEbayOffers } from "@/lib/comms/ebay-offers";
import { syncEbayTracking } from "@/lib/fulfillment/labels";
import { syncProblems } from "@/lib/comms/problems";
import { syncShipNotes } from "@/lib/comms/ship-notes";
import { ingestSiteMail } from "@/lib/comms/site-mail";
import { finishStaleOffers } from "@/lib/buying/offers";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

async function authorized(req: NextRequest): Promise<boolean> {
  const secret = process.env.CRON_SECRET;
  const header = req.headers.get("authorization");
  if (secret && header === `Bearer ${secret}`) return true;
  const session = await auth();
  return !!session?.user;
}

export async function GET(req: NextRequest) {
  if (!(await authorized(req))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    const result = await syncEbayMessages();
    // Notification emails from the other marketplaces (COMMS-2). Kept apart
    // so a problem on one side never blocks the other.
    let email: Awaited<ReturnType<typeof ingestCommsEmails>> | { errors: string[] };
    try {
      email = await ingestCommsEmails();
    } catch (err) {
      email = { errors: [`email: ${err instanceof Error ? err.message : String(err)}`] };
    }
    // eBay Best Offers against Todd's rule (COMMS-5). Also kept apart.
    let offers: Awaited<ReturnType<typeof syncEbayOffers>> | { errors: string[] };
    try {
      offers = await syncEbayOffers();
    } catch (err) {
      offers = { errors: [`offers: ${err instanceof Error ? err.message.slice(0, 200) : String(err)}`] };
    }
    // Tracking numbers eBay holds for shipped orders (COMMS-6a). Read-only.
    let tracking: Awaited<ReturnType<typeof syncEbayTracking>> | { errors: string[] };
    try {
      tracking = await syncEbayTracking();
    } catch (err) {
      tracking = { errors: [`tracking: ${err instanceof Error ? err.message.slice(0, 200) : String(err)}`] };
    }
    // What went wrong with packages, read from the cases above (COMMS-6c). Reads only.
    let problems: Awaited<ReturnType<typeof syncProblems>> | { errors: string[] };
    try {
      problems = await syncProblems();
    } catch (err) {
      problems = { errors: [`problems: ${err instanceof Error ? err.message.slice(0, 200) : String(err)}`] };
    }
    // Mail people write to the shops' own addresses (COMMS-6e). Reads only.
    let siteMail: Awaited<ReturnType<typeof ingestSiteMail>> | { errors: string[] };
    try {
      siteMail = await ingestSiteMail();
    } catch (err) {
      siteMail = { errors: [`site mail: ${err instanceof Error ? err.message.slice(0, 200) : String(err)}`] };
    }
    // Todd's note to Standard Envelope buyers (COMMS-6d). Does nothing while its setting is off.
    let notes: Awaited<ReturnType<typeof syncShipNotes>> | { errors: string[] };
    try {
      notes = await syncShipNotes();
    } catch (err) {
      notes = { errors: [`notes: ${err instanceof Error ? err.message.slice(0, 200) : String(err)}`] };
    }
    // We buy submissions whose browser never pressed the last step (WE-BUY-1).
    let buying: Awaited<ReturnType<typeof finishStaleOffers>> | { errors: string[] };
    try {
      buying = await finishStaleOffers();
    } catch (err) {
      buying = { errors: [`buying: ${err instanceof Error ? err.message.slice(0, 200) : String(err)}`] };
    }
    const errors = [...buying.errors, ...result.errors, ...email.errors, ...offers.errors, ...tracking.errors, ...problems.errors, ...notes.errors, ...siteMail.errors];
    const added = result.messagesAdded + ("cases" in email ? email.cases : 0);
    // Counts only — never message text or usernames in the logs.
    console.log(`[comms-sync] ${JSON.stringify({ ...result, errors: result.errors.length, email: { ...email, errors: email.errors.length }, offers: { ...offers, errors: offers.errors.length }, tracking: { ...tracking, errors: tracking.errors.length }, problems: { ...problems, errors: problems.errors.length }, notes: { ...notes, errors: notes.errors.length }, siteMail: { ...siteMail, errors: siteMail.errors.length }, buying: { ...buying, errors: buying.errors.length } })}`);
    return NextResponse.json({ ...result, messagesAdded: added, errors, email, offers, tracking, problems, notes, siteMail, buying }, { status: errors.length ? 207 : 200 });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Inbox sync failed" }, { status: 500 });
  }
}
