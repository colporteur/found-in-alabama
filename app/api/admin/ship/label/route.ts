// POST /api/admin/ship/label — how an eBay order's label was bought
// (Phase COMMS-6a). Signed-in admin; sent by the Label Combiner extension
// when an order is handed to Pirate Ship and when its tracking is known.
//   { venue: "ebay", order: "12-34567-89012", via: "pirate_ship", tracking?: "9400…" }
// Records the label source; fills the order's tracking only when none is on
// file. Changes nothing on eBay.

import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { noteLabel } from "@/lib/fulfillment/labels";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ ok: false, error: "Bad request" }, { status: 400 });
  try {
    const r = await noteLabel({ venue: body.venue, order: body.order, via: body.via, tracking: body.tracking });
    return NextResponse.json(r, { status: r.ok ? 200 : 400 });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message.slice(0, 160) : "error" }, { status: 500 });
  }
}
