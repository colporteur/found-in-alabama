// POST /api/buy/finish — { id, token }: the photos are in; open the inbox
// case and send the alert and the seller's confirmation (WE-BUY-1). Safe to
// call twice.

import { NextRequest, NextResponse } from "next/server";
import { tokenOk } from "@/lib/buying/token";
import { buySecret, finishOffer } from "@/lib/buying/offers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(req: NextRequest) {
  const secret = buySecret();
  const body = (await req.json().catch(() => null)) as { id?: string; token?: string } | null;
  const id = String(body?.id ?? "");
  if (!secret || !UUID.test(id) || !tokenOk(id, body?.token, secret)) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  const r = await finishOffer(id);
  // The case id is Todd's business, not the seller's.
  return r.ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: r.error }, { status: r.status });
}
