// GET /api/admin/listings/nifty-queue — approved drafts waiting to go to
// Nifty, with everything the extension's "Send approved to Nifty" needs
// (content, photo URLs, eBay category path, specifics, store categories and
// the Nifty template item to copy settings from). API key or session.
//
// ?edits=1 (extension 1.13.0+) also returns approved rewrites of reopened
// listings (lib/listings/reopen.ts), each with editNiftyId: the Nifty item to
// edit in place. They come first; an older extension never sees them.

import { NextRequest, NextResponse } from "next/server";
import { listingCaller } from "@/lib/listings/auth";
import { niftyEditQueue, niftyQueue } from "@/lib/listings/nifty";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const who = await listingCaller(req);
  if (!who) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const limit = Math.min(300, Math.max(1, Number(req.nextUrl.searchParams.get("limit")) || 300));
  const edits = req.nextUrl.searchParams.get("edits") === "1" ? await niftyEditQueue() : [];
  return NextResponse.json({ ok: true, items: [...edits, ...(await niftyQueue(limit))] });
}
