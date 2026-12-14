// POST /api/gift/quote — price a cart that buys or spends a gift
// certificate (GIFT-1). Body { site, lines, gifts, giftCodes, couponCode }.
// The same pricing checkout uses (lib/gift/checkout priceGiftCart), with no
// eBay live check and nothing held; the cart page shows the result.

import { NextRequest, NextResponse } from "next/server";
import { PROMO_COOKIE } from "@/lib/shop/coupons";
import { GIFT_SITES, type GiftSite } from "@/lib/gift/core";
import { priceGiftCart, pricingForCart, type GiftCartBody } from "@/lib/gift/checkout";
import { giftOpen } from "@/lib/gift/settings";
import { visitorOf } from "@/lib/gift/limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  if (!(await giftOpen())) return NextResponse.json({ ok: false, error: "Not found." }, { status: 404 });
  let body: GiftCartBody & { site?: unknown };
  try {
    body = (await req.json()) as GiftCartBody & { site?: unknown };
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid request." }, { status: 400 });
  }
  const site = GIFT_SITES.find((s) => s === body.site) as GiftSite | undefined;
  if (!site) return NextResponse.json({ ok: false, error: "Unknown store." }, { status: 400 });
  const priced = await priceGiftCart(site, body, req.cookies.get(PROMO_COOKIE)?.value, visitorOf(req.headers));
  if (!priced.ok) {
    const { status, ...rest } = priced;
    return NextResponse.json(rest, { status });
  }
  return NextResponse.json(pricingForCart(priced));
}
