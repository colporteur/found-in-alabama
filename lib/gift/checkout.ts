// Gift certificates (GIFT-1): checkout for any cart that buys a gift
// certificate, spends one, or carries a coupon code typed in the cart.
// The three stores' checkout routes hand such a cart to giftCheckout and
// keep their own code for every other order, so an ordinary order is
// untouched by this file.
//
// Why a separate road: Stripe Checkout takes one discount per session and
// its coupons cannot lower the shipping line. So here the app works out
// who pays what (lib/gift/core planPayment) and gives Stripe one made-up
// amount-off coupon (code discount + certificate on items) and a shipping
// line already lowered by the certificate's share. A fully covered order
// still goes through Stripe (total 0, no card asked for), which keeps the
// address form and the one webhook.

import { NextRequest, NextResponse } from "next/server";
import Stripe from "stripe";
import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { tesOrders, tesOrderItems } from "@/db/schema";
import { PROMO_COOKIE, cleanCode } from "@/lib/shop/coupons";
import { resolveCart } from "@/lib/tes/orders";
import { resolveFiaCart } from "@/lib/fia/orders";
import { serviceLabel } from "@/lib/fia/shipping";
import { liveCheckAvailability } from "@/lib/tes/live-check";
import { isTesHostName } from "@/lib/tes/host";
import { rnrPrefix } from "@/lib/rnr/host";
import { NOT_SHIPPING } from "@/lib/tes/pirate-ship";
import { SITES } from "@/lib/sites";
import { cleanGiftCode, cleanGiftPurchase, dollars, maskGiftCode, planPayment, type GiftPurchase, type GiftSite, type PaymentPlan } from "./core";
import {
  activateCardsForOrder,
  createPendingCard,
  dropPendingCardsForOrder,
  holdForOrder,
  lookupGiftCode,
  redeemHoldsForOrder,
  releaseHoldsForOrder,
  type GiftCard,
} from "./ledger";
import { sendBuyerMail, sendRecipientMail } from "./mail";
import { giftReview } from "./settings";
import { TOO_MANY, noteBadCode, tooManyBadCodes, visitorOf } from "./limit";

type Row = Record<string, unknown>;
async function rows(q: ReturnType<typeof sql>): Promise<Row[]> {
  const res = (await db.execute(q)) as { rows?: Row[] };
  return res.rows ?? [];
}

export const MAX_GIFTS_PER_ORDER = 5;
export const MAX_CODES_PER_ORDER = 5;
/** Stripe's shortest session life is 30 minutes; holds last 45. */
const SESSION_MINUTES = 31;

export type GiftCartBody = {
  lines?: { itemId: string; quantity: number }[];
  /** Gift certificates being bought (the purchase form's fields). */
  gifts?: unknown;
  /** Gift certificate codes to pay with. */
  giftCodes?: unknown;
  /** An invoice coupon code typed in the cart. */
  couponCode?: unknown;
};

/** Does this cart need the gift road? Anything else stays on the old one. */
export function hasGiftParts(body: GiftCartBody | null | undefined): boolean {
  if (!body) return false;
  return (
    (Array.isArray(body.gifts) && body.gifts.length > 0) ||
    (Array.isArray(body.giftCodes) && body.giftCodes.length > 0) ||
    (typeof body.couponCode === "string" && body.couponCode.trim() !== "")
  );
}

// ─── the merchandise, from whichever store's resolver ───────────────────────

type MerchLine = { itemId: string; title: string; sku: string | null; imageUrl: string | null; unitPrice: number; quantity: number; shipClass: string; weightOz?: number };
type Merch = {
  lines: MerchLine[];
  subtotalCents: number;
  shippingCents: number;
  free: boolean;
  shipLabel: string;
  /** Store-specific columns for the tes_orders row. */
  orderValues: { governingShipClass: string; freeShipping: boolean; packageWeightOz?: string; shipService?: string };
};

type MerchResult = { ok: true; merch: Merch | null } | { ok: false; error: string; unavailable: string[] };

async function resolveMerch(site: GiftSite, reqLines: GiftCartBody["lines"]): Promise<MerchResult> {
  const lines = Array.isArray(reqLines) ? reqLines : [];
  if (lines.length === 0) return { ok: true, merch: null };
  const cents = (ls: { unitPrice: number; quantity: number }[]) => ls.reduce((a, l) => a + Math.round(l.unitPrice * 100) * l.quantity, 0);
  if (site === "tes") {
    const r = await resolveCart(lines);
    if (!r.ok) return r;
    return {
      ok: true,
      merch: {
        lines: r.lines,
        subtotalCents: cents(r.lines),
        shippingCents: Math.round(r.quote.shipping * 100),
        free: r.quote.free,
        shipLabel: r.quote.free ? "Free shipping" : "Shipping & handling",
        orderValues: { governingShipClass: r.quote.governingClass, freeShipping: r.quote.free },
      },
    };
  }
  const r = await resolveFiaCart(lines);
  if (!r.ok) return r;
  return {
    ok: true,
    merch: {
      lines: r.lines,
      subtotalCents: cents(r.lines),
      shippingCents: Math.round(r.quote.shipping * 100),
      free: r.quote.free,
      shipLabel: r.quote.free ? "Free shipping" : serviceLabel(r.quote.service),
      orderValues: { governingShipClass: r.quote.service, freeShipping: r.quote.free, packageWeightOz: r.quote.weightOz.toFixed(2), shipService: r.quote.service },
    },
  };
}

// ─── codes ──────────────────────────────────────────────────────────────────

type Coupon = { code: string; percent: number; promoId: string | null };

/** An invoice coupon code that is still good (not used, not expired). */
async function findCoupon(raw: unknown): Promise<Coupon | null> {
  const code = cleanCode(typeof raw === "string" ? raw : null);
  if (!code) return null;
  const [r] = await rows(sql`
    SELECT code, percent, stripe_promo_id FROM coupon_codes
    WHERE upper(code) = ${code} AND redeemed_at IS NULL AND expires_at > now()`);
  return r ? { code: String(r.code), percent: Number(r.percent), promoId: (r.stripe_promo_id as string | null) ?? null } : null;
}

const WHY: Record<string, string> = {
  unknown: "isn't a gift certificate code we recognize. Check it and try again.",
  not_active: "is no longer active. Email us and we'll look into it.",
  expired: "has passed its date. Email us and we'll sort it out.",
  empty: "has been fully used.",
};

/** What kind of code is this, and is it good? For the cart's code box. */
export async function identifyCode(
  raw: unknown,
  /** Who is asking (lib/gift/limit visitorOf), for the wrong-code limit. */
  visitor: string | null = null
): Promise<
  | { ok: true; kind: "gift"; code: string; masked: string; balanceCents: number }
  | { ok: true; kind: "coupon"; code: string; percent: number }
  | { ok: false; error: string; limited?: boolean }
> {
  const typed = typeof raw === "string" ? raw : "";
  if (await tooManyBadCodes(visitor)) return { ok: false, error: TOO_MANY, limited: true };
  const gift = cleanGiftCode(typed);
  if (gift) {
    const found = await lookupGiftCode(gift);
    if (!found.ok && found.reason === "unknown") await noteBadCode(visitor);
    if (!found.ok) return { ok: false, error: `That code ${WHY[found.reason]}` };
    return { ok: true, kind: "gift", code: gift, masked: maskGiftCode(gift), balanceCents: found.card.balanceCents };
  }
  if (cleanCode(typed)) {
    const c = await findCoupon(typed);
    if (!c) return { ok: false, error: "That coupon code has been used or has expired." };
    return { ok: true, kind: "coupon", code: c.code, percent: c.percent };
  }
  await noteBadCode(visitor);
  return { ok: false, error: "That doesn't look like one of our codes. Gift certificate codes start with GIFT." };
}

// ─── pricing a cart ─────────────────────────────────────────────────────────

export type GiftPricing =
  | { ok: true; merch: Merch | null; purchases: GiftPurchase[]; coupon: Coupon | null; cards: GiftCard[]; plan: PaymentPlan }
  | { ok: false; status: number; error: string; unavailable?: string[]; badGiftCodes?: string[]; badCoupon?: boolean; badGift?: number };

/** Everything checkout will charge, rebuilt from the database. Nothing the
 *  browser says about money is used. cookieCode is a coupon code carried
 *  in from an invoice QR; unlike a typed one, a bad one is just ignored. */
export async function priceGiftCart(site: GiftSite, body: GiftCartBody, cookieCode: string | null | undefined, visitor: string | null = null): Promise<GiftPricing> {
  const rawGifts = Array.isArray(body.gifts) ? body.gifts : [];
  if (rawGifts.length > MAX_GIFTS_PER_ORDER) return { ok: false, status: 400, error: `Up to ${MAX_GIFTS_PER_ORDER} gift certificates per order.` };
  const purchases: GiftPurchase[] = [];
  for (let i = 0; i < rawGifts.length; i++) {
    const r = cleanGiftPurchase({ ...(rawGifts[i] && typeof rawGifts[i] === "object" ? (rawGifts[i] as object) : {}), site });
    if (!r.ok) return { ok: false, status: 400, error: `Gift certificate ${rawGifts.length > 1 ? `${i + 1}: ` : ""}${r.error}`, badGift: i };
    purchases.push(r.purchase);
  }

  const m = await resolveMerch(site, body.lines);
  if (!m.ok) return { ok: false, status: 409, error: m.error, unavailable: m.unavailable };
  const merch = m.merch;
  if (!merch && purchases.length === 0) return { ok: false, status: 400, error: "Cart is empty." };

  const typedCoupon = typeof body.couponCode === "string" && body.couponCode.trim() !== "";
  const coupon = await findCoupon(typedCoupon ? body.couponCode : cookieCode);
  if (typedCoupon && !coupon) return { ok: false, status: 409, error: "That coupon code has been used or has expired.", badCoupon: true };

  const typedCodes = Array.isArray(body.giftCodes) ? body.giftCodes : [];
  const codes = [...new Set(typedCodes.map((c) => cleanGiftCode(typeof c === "string" ? c : null)).filter((c): c is string => !!c))];
  if (codes.length !== typedCodes.length) {
    return { ok: false, status: 409, error: "One of the gift certificate codes isn't right. Remove it and enter it again.", badGiftCodes: typedCodes.filter((c) => !cleanGiftCode(typeof c === "string" ? c : null)).map(String) };
  }
  if (codes.length > MAX_CODES_PER_ORDER) return { ok: false, status: 400, error: `Up to ${MAX_CODES_PER_ORDER} gift certificates can pay for one order.` };
  if (codes.length && (await tooManyBadCodes(visitor))) return { ok: false, status: 429, error: TOO_MANY, badGiftCodes: codes };
  const cards: GiftCard[] = [];
  for (const code of codes) {
    const found = await lookupGiftCode(code);
    if (!found.ok && found.reason === "unknown") await noteBadCode(visitor);
    if (!found.ok) return { ok: false, status: 409, error: `Gift certificate ${maskGiftCode(code)} ${WHY[found.reason]}`, badGiftCodes: [code] };
    cards.push(found.card);
  }

  const plan = planPayment({
    merchandiseCents: merch?.subtotalCents ?? 0,
    shippingCents: merch?.shippingCents ?? 0,
    giftPurchaseCents: purchases.reduce((a, p) => a + p.amountCents, 0),
    couponPercent: merch && coupon ? coupon.percent : null,
    cardBalancesCents: cards.map((c) => c.balanceCents),
  });
  return { ok: true, merch, purchases, coupon: merch ? coupon : null, cards, plan };
}

/** The cart page's view of a priced cart (no full codes, no ids). */
export function pricingForCart(p: Extract<GiftPricing, { ok: true }>) {
  return {
    ok: true as const,
    merchandiseCents: p.merch?.subtotalCents ?? 0,
    shippingCents: p.merch?.shippingCents ?? 0,
    shippingFree: p.merch?.free ?? false,
    shipLabel: p.merch?.shipLabel ?? null,
    giftPurchaseCents: p.purchases.reduce((a, x) => a + x.amountCents, 0),
    coupon: p.coupon && p.plan.couponOffCents > 0 ? { code: p.coupon.code, percent: p.coupon.percent, offCents: p.plan.couponOffCents } : null,
    cards: p.cards.map((c, i) => ({ code: c.code, masked: maskGiftCode(c.code), balanceCents: c.balanceCents, useCents: p.plan.giftByCardCents[i] ?? 0 })),
    giftAppliedCents: p.plan.giftAppliedCents,
    chargeCents: p.plan.chargeCents,
  };
}

// ─── checkout ───────────────────────────────────────────────────────────────

function returnBase(site: GiftSite, req: NextRequest): string {
  const host = req.headers.get("host") ?? SITES[site].hosts[0];
  const proto = req.headers.get("x-forwarded-proto") ?? "https";
  const prefix = site === "tes" ? (isTesHostName(host) ? "" : "/tes") : site === "rnr" ? rnrPrefix() : "";
  return `${proto}://${host}${prefix}`;
}

async function undo(orderId: string): Promise<void> {
  await releaseHoldsForOrder(orderId).catch((e) => console.error("[gift] release failed", orderId, e));
  await dropPendingCardsForOrder(orderId).catch((e) => console.error("[gift] drop failed", orderId, e));
  await db.update(tesOrders).set({ status: "canceled" }).where(eq(tesOrders.id, orderId)).catch(() => {});
}

/** POST body → a Stripe Checkout Session for a cart with gift parts. */
export async function giftCheckout(req: NextRequest, site: GiftSite, body: GiftCartBody): Promise<NextResponse> {
  const secretKey = process.env.STRIPE_SECRET_KEY;
  if (!secretKey) return NextResponse.json({ error: "Checkout is not configured yet." }, { status: 503 });

  const priced = await priceGiftCart(site, body, req.cookies.get(PROMO_COOKIE)?.value, visitorOf(req.headers));
  if (!priced.ok) {
    const { status, ok: _ok, ...rest } = priced;
    return NextResponse.json(rest, { status });
  }
  const { merch, purchases, coupon, cards, plan } = priced;

  if (merch) {
    // Buy-time live check against eBay (the mirror can be ~15 min stale).
    const live = await liveCheckAvailability(merch.lines.map((l) => ({ itemId: l.itemId, quantity: l.quantity })));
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
  }

  const merchCents = merch?.subtotalCents ?? 0;
  const shippingCents = merch?.shippingCents ?? 0;
  const boughtCents = purchases.reduce((a, p) => a + p.amountCents, 0);
  const money = (c: number) => (c / 100).toFixed(2);

  // The order row. total is the full value of the sale (items less the
  // coupon, plus shipping), however it was paid; certificates bought are
  // kept apart in gift_bought because that money is not a sale.
  const [order] = await db
    .insert(tesOrders)
    .values({
      source: site,
      status: "pending",
      subtotal: money(merchCents),
      shipping: money(shippingCents),
      total: money(merchCents - plan.couponOffCents + shippingCents),
      governingShipClass: merch?.orderValues.governingShipClass ?? "gift",
      freeShipping: merch?.orderValues.freeShipping ?? false,
      ...(merch?.orderValues.packageWeightOz ? { packageWeightOz: merch.orderValues.packageWeightOz } : {}),
      ...(merch?.orderValues.shipService ? { shipService: merch.orderValues.shipService } : {}),
      ...(plan.couponOffCents > 0 && coupon ? { discount: money(plan.couponOffCents), couponCode: coupon.code } : {}),
      // Nothing to delist when the order is only gift certificates.
      ...(merch ? {} : { delistStatus: "done" }),
    })
    .returning({ id: tesOrders.id });

  try {
    // gift_paid = the part of this order certificates pay (the card is
    // charged total - gift_paid + gift_bought). Plain SQL: see db/schema.ts.
    await db.execute(sql`
      UPDATE tes_orders SET gift_paid = ${plan.giftAppliedCents > 0 ? money(plan.giftAppliedCents) : null}::numeric,
                            gift_bought = ${boughtCents > 0 ? money(boughtCents) : null}::numeric
      WHERE id = ${order.id}::uuid`);
    if (merch) {
      await db.insert(tesOrderItems).values(
        merch.lines.map((l) => ({
          orderId: order.id,
          itemId: l.itemId,
          title: l.title,
          sku: l.sku,
          unitPrice: l.unitPrice.toFixed(2),
          quantity: l.quantity,
          shipClass: l.shipClass,
          imageUrl: l.imageUrl,
          ...(l.weightOz != null ? { weightOz: l.weightOz.toFixed(2) } : {}),
        }))
      );
    }
    for (const p of purchases) await createPendingCard(p, order.id);

    // Set the certificates' money aside. If any of it has gone since the
    // cart was priced (another checkout got there first), stop here.
    for (let i = 0; i < cards.length; i++) {
      const use = plan.giftByCardCents[i] ?? 0;
      if (use <= 0) continue;
      if (!(await holdForOrder(cards[i].id, use, order.id))) {
        await undo(order.id);
        return NextResponse.json({ error: "A gift certificate's balance just changed. Look over your cart and try again." }, { status: 409 });
      }
    }

    const stripe = new Stripe(secretKey);
    let discounts: Stripe.Checkout.SessionCreateParams.Discount[] | undefined;
    if (plan.stripeAmountOffCents > 0) {
      const parts = [plan.couponOffCents > 0 && coupon ? `${coupon.percent}% code` : null, plan.giftOnItemsCents > 0 ? "gift certificate" : null].filter(Boolean).join(" + ");
      const off = await stripe.coupons.create({
        amount_off: plan.stripeAmountOffCents,
        currency: "usd",
        duration: "once",
        max_redemptions: 1,
        name: (parts.charAt(0).toUpperCase() + parts.slice(1)).slice(0, 40),
        metadata: { tesOrderId: order.id },
      });
      discounts = [{ coupon: off.id }];
    }

    const base = returnBase(site, req);
    const shipName =
      plan.giftOnShippingCents > 0
        ? plan.stripeShippingCents === 0
          ? "Shipping (paid by gift certificate)"
          : `Shipping (${dollars(plan.giftOnShippingCents)} paid by gift certificate)`
        : merch?.shipLabel ?? "Shipping";
    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      client_reference_id: order.id,
      ...(discounts ? { discounts } : {}),
      line_items: [
        ...(merch?.lines ?? []).map((l) => ({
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
        ...purchases.map((p) => ({
          quantity: 1,
          price_data: {
            currency: "usd",
            unit_amount: p.amountCents,
            product_data: {
              name: `Gift certificate for ${p.recipientName}`.slice(0, 120),
              description: p.delivery === "mail" ? "Printed and mailed" : p.sendOn ? `Emailed on ${p.sendOn}` : "Emailed within minutes",
              metadata: { gift: "1" },
            },
          },
        })),
      ],
      ...(merch
        ? {
            shipping_address_collection: { allowed_countries: ["US" as const] },
            shipping_options: [
              {
                shipping_rate_data: {
                  display_name: shipName,
                  type: "fixed_amount" as const,
                  fixed_amount: { amount: plan.stripeShippingCents, currency: "usd" },
                },
              },
            ],
          }
        : {}),
      ...(site === "rnr" && plan.chargeCents > 0 ? { payment_intent_data: { statement_descriptor_suffix: "REVELRY" } } : {}),
      expires_at: Math.floor(Date.now() / 1000) + SESSION_MINUTES * 60,
      // gift = "1" tells the webhook this order went down the gift road.
      metadata: { tesOrderId: order.id, site, gift: "1" },
      success_url: `${base}/checkout/success?session_id={CHECKOUT_SESSION_ID}${purchases.length ? "&gift=1" : ""}`,
      cancel_url: `${base}/cart`,
    });

    await db.update(tesOrders).set({ stripeSessionId: session.id }).where(eq(tesOrders.id, order.id));
    return NextResponse.json({ url: session.url });
  } catch (err) {
    console.error("[gift] checkout failed", order.id, err);
    await undo(order.id);
    return NextResponse.json({ error: "Checkout failed — please try again." }, { status: 500 });
  }
}

// ─── the webhook's side ─────────────────────────────────────────────────────

/** A gift-road order was paid: certificates used are redeemed, ones bought
 *  become real and are emailed, the coupon code is marked used. Every step
 *  is safe to repeat and none can fail the webhook. */
export async function giftOnPaid(stripe: Stripe, session: Stripe.Checkout.Session, orderId: string): Promise<void> {
  const step = async (name: string, fn: () => Promise<unknown>) => {
    try {
      await fn();
    } catch (err) {
      console.error(`[gift] paid step failed: ${name}`, orderId, err);
    }
  };
  await step("redeem", () => redeemHoldsForOrder(orderId));

  await step("coupon", async () => {
    const used = await rows(sql`
      UPDATE coupon_codes c SET redeemed_at = now(), redeemed_order_id = ${orderId}::uuid
      FROM tes_orders o
      WHERE o.id = ${orderId}::uuid AND o.coupon_code IS NOT NULL AND upper(c.code) = upper(o.coupon_code) AND c.redeemed_at IS NULL
      RETURNING c.stripe_promo_id`);
    const promo = used[0]?.stripe_promo_id as string | null | undefined;
    // Stripe never saw this code used, so switch it off there too.
    if (promo) await stripe.promotionCodes.update(promo, { active: false });
  });

  await step("not shipping", () =>
    // An order of gift certificates alone has nothing to pack.
    db.execute(sql`
      UPDATE tes_orders SET carrier = ${NOT_SHIPPING}, shipped_at = now(), delist_status = 'done'
      WHERE id = ${orderId}::uuid AND NOT EXISTS (SELECT 1 FROM tes_order_items i WHERE i.order_id = tes_orders.id)`)
  );

  let hold: string | null = null;
  await step("review", async () => {
    hold = await reviewReason(stripe, session, orderId);
  });
  let cards: GiftCard[] = [];
  await step("activate", async () => {
    cards = await activateCardsForOrder(orderId, { name: session.customer_details?.name ?? null, email: session.customer_details?.email ?? null }, new Date(), hold);
  });
  // (Held certificates are skipped by both sends; they go out on release.)
  for (const c of cards) await step("recipient email", () => sendRecipientMail(c));
  if (cards.length) await step("buyer email", () => sendBuyerMail(cards));
}

/** Should the certificates this order bought wait for Todd? Returns the
 *  reason, or null to send them straight away. Rules from /admin/gift-cards. */
async function reviewReason(stripe: Stripe, session: Stripe.Checkout.Session, orderId: string): Promise<string | null> {
  const [p] = await rows(sql`SELECT COALESCE(max(amount_cents), 0)::int AS top, count(*)::int AS n FROM gift_cards WHERE source_order_id = ${orderId}::uuid AND status = 'pending'`);
  if (!Number(p?.n ?? 0)) return null;
  const rules = await giftReview();
  if (rules.holdAtCents != null && Number(p.top) >= rules.holdAtCents) return `${dollars(Number(p.top))} is at or over your review amount of ${dollars(rules.holdAtCents)}`;
  if (rules.holdRisk) {
    const pi = typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id;
    if (pi) {
      const intent = await stripe.paymentIntents.retrieve(pi, { expand: ["latest_charge"] });
      const charge = intent.latest_charge && typeof intent.latest_charge === "object" ? intent.latest_charge : null;
      const risk = charge?.outcome?.risk_level;
      if (risk === "elevated" || risk === "highest") return `Stripe rated this payment's risk as ${risk}`;
    }
  }
  return null;
}

/** gift_paid and gift_bought for an order, in dollars (0 when none, or
 *  before migration 0074). */
export async function giftAmountsForOrder(orderId: string): Promise<{ paid: number; bought: number }> {
  try {
    const [r] = await rows(sql`SELECT gift_paid, gift_bought FROM tes_orders WHERE id = ${orderId}::uuid`);
    return { paid: Number(r?.gift_paid ?? 0), bought: Number(r?.gift_bought ?? 0) };
  } catch {
    return { paid: 0, bought: 0 };
  }
}

/** The Stripe session ran out or was abandoned: held money goes back and
 *  the never-paid certificates go. Harmless for an order with neither. */
export async function giftOnExpired(orderId: string): Promise<void> {
  await releaseHoldsForOrder(orderId);
  await dropPendingCardsForOrder(orderId);
}
