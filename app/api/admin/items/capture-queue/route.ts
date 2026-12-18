// GET /api/admin/items/capture-queue — items FIA sent to Nifty that the
// Nifty capture still needs to read (lib/registry/capture-queue.ts). The FIA
// Nifty Sync extension (1.14.0+) finds them in Nifty's Listed view in the
// background and posts them to /api/admin/items/capture. API key or session.

import { NextRequest, NextResponse } from "next/server";
import { listingCaller } from "@/lib/listings/auth";
import { captureQueue, QUEUE_DAYS } from "@/lib/registry/capture-queue";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const who = await listingCaller(req);
  if (!who) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const limit = Math.min(200, Math.max(1, Number(req.nextUrl.searchParams.get("limit")) || 200));
  const items = await captureQueue(limit);
  return NextResponse.json({ ok: true, days: QUEUE_DAYS, items });
}
