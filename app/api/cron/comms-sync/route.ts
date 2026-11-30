// GET /api/cron/comms-sync — Phase COMMS-1. Pulls eBay buyer conversations
// and eBay's own notices into the customer inbox (lib/comms/sync.ts).
// Read-only against eBay. No-ops (configured:false) until the eBay
// connection has been re-authorized with the messaging scope.

import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { syncEbayMessages } from "@/lib/comms/sync";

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
    // Counts only — never message text or usernames in the logs.
    console.log(`[comms-sync] ${JSON.stringify({ ...result, errors: result.errors.length })}`);
    return NextResponse.json(result, { status: result.errors.length ? 207 : 200 });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Inbox sync failed" }, { status: 500 });
  }
}
