// POST /api/admin/listings/reopen { draftPrefix? | niftyId? | draftId? | title (+ sku) }
// Reopen a listed draft so a piece Todd left out can be added
// (lib/listings/reopen.ts). Called by the small "+" the FIA extension puts on
// a Nifty inventory row (it reads "FIA 1a2b3c4d" from the row's private
// notes), or from the draft page. The listing itself is not touched.
// API key or session.

import { NextRequest, NextResponse } from "next/server";
import { listingCaller } from "@/lib/listings/auth";
import { parseReopenRef, reopenListing } from "@/lib/listings/reopen";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const who = await listingCaller(req);
  if (!who) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const ref = parseReopenRef(b);
  if (!ref) return NextResponse.json({ error: "Give draftPrefix (8 characters), niftyId, draftId or the listing's title" }, { status: 400 });
  try {
    const out = await reopenListing(ref, who);
    return NextResponse.json({ ok: true, ...out, path: `/admin/listings/${out.draftId}#add-piece` });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 409 });
  }
}
