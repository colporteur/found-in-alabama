// POST /api/rnr/checkout — Stripe Checkout Session for a Revelry &
// Reverence cart. The same engine as /api/fia/checkout (lib/fia/orders:
// prices, discount and weight-based shipping rebuilt server-side, live
// eBay availability check before any money is taken). The order goes into
// the shared tes_orders table with source = "rnr", so the Stripe webhook,
// delist queue, Nifty extension and orders board all pick it up.
//
// Differences from FIA: source and site are "rnr", the return URLs carry
// the R&R link prefix, and the card statement reads FOUNDINAL* REVELRY
// (the account's shortened descriptor plus this suffix).
//
// Not live yet: until SITES.rnr.live only a signed-in admin can check out.

import { NextRequest, NextResponse } from "next/server";
import Stripe from "stripe";
import { eq } from "drizzle-orm";
import { auth } from "@/auth";
import { db } from "@/db";
import { tesOrders, tesOrderItems } from "@/db/schema";
import { PROMO_COOKIE, promoForCheckout } from "@/lib/shop/coupons";
import { resolveFiaCart, type FiaCheckoutLine } from "@/lib/fia/orders";
import { liveCheckAvailability } from "@/lib/tes/live-check";
import { giftCheckout, hasGiftParts, type GiftCartBody } from "@/lib/gift/checkout";
import { giftOpen } from "@/lib/gift/settings";
import { serviceLabel } from "@/lib/fia/shipping";
import { rnrPrefix } from "@/lib/rnr/host";
import { SITES } from "@/lib/sites";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

/** Shown after the account's shortened descriptor: "FOUNDINAL* REVELRY". */
const STATEMENT_SUFFIX = "REVELRY";

export async function POST(req: NextRequest) {
  if (!SITES.rnr.live) {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json({ error: "Not found." }, { status: 404 });
    }
  }

  const secretKey = process.env.STRIPE_SECRET_KEY;
  if (!secretKey) {
    return NextResponse.json({ error: "Checkout is not configured yet." }, { status: 503 });
  }

  let body: { lines?: FiaCheckoutLine[] };
  try {
    body = (await req.json()) as { lines?: FiaCheckoutLine[] };
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }


  // GIFT-1: a cart that buys or spends a gift certificate (or carries a
  // coupon code typed in the cart) takes its own road. Every other cart
  // goes on exactly as before.
  if (hasGiftParts(body as GiftCartBody)) {
    if (!(await giftOpen())) {
      return NextResponse.json({ error: "Gift certificates aren't available yet." }, { status: 404 });
    }
    return giftCheckout(req, "rnr", body as GiftCartBody);
  }
  const resolution = await resolveFiaCart(body.lines ?? []);
  if (!resolution.ok) {
    return NextResponse.json({ error: resolution.error, unavailable: resolution.unavailable }, { status: 409 });
  }
  const { lines, quote } = resolution;

  // Buy-time live check against eBay (the mirror can be ~15 min stale).
  const live = await liveCheckAvailability(lines.map((l) => ({ itemId: l.itemId, quantity: l.quantity })));
  if (live.unavailable.length > 0) {
    return NextResponse.json(
      {
        error:
          live.unavailable.length === 1
            ? "One item in your cart just sold elsewhere and has been removed."
            : `${live.unavailable.length} items in your cart just sold elsewhere and have been removed.`,
        unavailable: live.unavailable,
      },
      { status: 409 }
    );
  }

  const host = req.headers.get("host") ?? SITES.rnr.hosts[0];
  const proto = req.headers.get("x-forwarded-proto") ?? "https";
  const base = `${proto}://${host}${rnrPrefix()}`;
  const stripe = new Stripe(secretKey);
  const carriedPromo = await promoForCheckout(stripe, req.cookies.get(PROMO_COOKIE)?.value);

  // Pending order first, so the webhook has a row to flip even if the
  // buyer closes the tab mid-payment.
  const [order] = await db
    .insert(tesOrders)
    .values({
      source: "rnr",
      status: "pending",
      subtotal: quote.subtotal.toFixed(2),
      shipping: quote.shipping.toFixed(2),
      total: (quote.subtotal + quote.shipping).toFixed(2),
      governingShipClass: quote.service,
      freeShipping: quote.free,
      packageWeightOz: quote.weightOz.toFixed(2),
      shipService: quote.service,
    })
    .returning({ id: tesOrders.id });

  await db.insert(tesOrderItems).values(
    lines.map((l) => ({
      orderId: order.id,
      itemId: l.itemId,
      title: l.title,
      sku: l.sku,
      unitPrice: l.unitPrice.toFixed(2),
      quantity: l.quantity,
      shipClass: l.shipClass,
      imageUrl: l.imageUrl,
      weightOz: l.weightOz.toFixed(2),
    }))
  );

  const session = await stripe.checkout.sessions.create({
    mode: "payment",
    client_reference_id: order.id,
    ...(carriedPromo ? { discounts: [{ promotion_code: carriedPromo }] } : { allow_promotion_codes: true }),
    line_items: lines.map((l) => ({
      quantity: l.quantity,
      price_data: {
        currency: "usd",
        unit_amount: Math.round(l.unitPrice * 100),
        product_data: {
          name: l.title.slice(0, 120),
          ...(l.imageUrl ? { images: [l.imageUrl] } : {}),
          metadata: { ebayItemId: l.itemId },
        },
      },
    })),
    shipping_address_collection: { allowed_countries: ["US"] },
    shipping_options: [
      {
        shipping_rate_data: {
          display_name: quote.free ? "Free shipping" : serviceLabel(quote.service),
          type: "fixed_amount",
          fixed_amount: { amount: Math.round(quote.shipping * 100), currency: "usd" },
        },
      },
    ],
    payment_intent_data: { statement_descriptor_suffix: STATEMENT_SUFFIX },
    // tesOrderId is the key the shared webhook reads (name kept for
    // compatibility); site tells the storefronts' orders apart.
    metadata: { tesOrderId: order.id, site: "rnr" },
    success_url: `${base}/checkout/success?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${base}/cart`,
  });

  await db.update(tesOrders).set({ stripeSessionId: session.id }).where(eq(tesOrders.id, order.id));

  return NextResponse.json({ url: session.url });
}
