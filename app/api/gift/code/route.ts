// POST /api/gift/code — the cart's code box (GIFT-1). Body { code }. Says
// whether it is a gift certificate (and its balance) or an invoice coupon
// code (and its percent), or why it can't be used.

import { NextRequest, NextResponse } from "next/server";
import { identifyCode } from "@/lib/gift/checkout";
import { giftOpen } from "@/lib/gift/settings";
import { visitorOf } from "@/lib/gift/limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  if (!(await giftOpen())) return NextResponse.json({ ok: false, error: "Not found." }, { status: 404 });
  let code: unknown;
  try {
    code = ((await req.json()) as { code?: unknown }).code;
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid request." }, { status: 400 });
  }
  const r = await identifyCode(code, visitorOf(req.headers));
  return NextResponse.json(r, { status: r.ok ? 200 : "limited" in r && r.limited ? 429 : 409 });
}
