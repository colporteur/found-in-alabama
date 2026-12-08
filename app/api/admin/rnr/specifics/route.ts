// GET  /api/admin/rnr/specifics  -> { remaining, total }
// POST /api/admin/rnr/specifics  -> looks one batch of listings up on eBay
//
// Fetches eBay item specifics (artist, label, speed, author...) for
// Revelry & Reverence listings that have none saved yet. Each listing is
// one GetItem call against eBay's daily limit, so the page asks for small
// batches and stops when eBay says the limit is reached.

import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { fetchSpecificsBatch, specificsQueue } from "@/lib/rnr/specifics";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET() {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  try {
    const q = await specificsQueue();
    return NextResponse.json({ ok: true, remaining: q.todo.length, total: q.total });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message.slice(0, 200) : "Failed" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as { limit?: number };
  try {
    const batch = await fetchSpecificsBatch(Number(body.limit) || 10);
    return NextResponse.json({ ok: true, ...batch });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message.slice(0, 200) : "Failed" }, { status: 500 });
  }
}
