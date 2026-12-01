// POST /api/buy — step 1 of a "We buy" submission (WE-BUY-1), public.
// Body: the form's fields as JSON. Stores them and returns { id, token };
// the browser then sends each photo to /api/buy/photo and ends with
// /api/buy/finish, which opens the inbox case and sends the emails.
// Nothing here makes an offer: it records what a seller is asking.

import { NextRequest, NextResponse } from "next/server";
import { cleanSubmission, looksAutomated } from "@/lib/buying/core";
import { uploadToken } from "@/lib/buying/token";
import { buySecret, buyingReady, ipHash, startOffer } from "@/lib/buying/offers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function POST(req: NextRequest) {
  const secret = buySecret();
  if (!secret || !(await buyingReady())) return NextResponse.json({ error: "The form isn't available right now. Please try again later." }, { status: 503 });
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") return NextResponse.json({ error: "That didn't come through. Please try again." }, { status: 400 });
  // A bot gets the same answer a person would, and nothing is stored.
  if (looksAutomated(body)) return NextResponse.json({ ok: true, id: null, token: null });
  const clean = cleanSubmission(body);
  if (!clean.ok) return NextResponse.json({ error: clean.error, field: clean.field }, { status: 400 });
  const started = await startOffer(clean.value, ipHash(req.headers.get("x-forwarded-for")));
  if (!started.ok) return NextResponse.json({ error: started.error }, { status: started.status });
  return NextResponse.json({ ok: true, id: started.id, token: uploadToken(started.id, secret) });
}
