// POST /api/tes/stripe-webhook — Stripe event receiver for TES checkout
// and (Phase FIA-SHOP-1) foundinalabama.com checkout — both write
// tes_orders rows keyed by metadata.tesOrderId; source tells them apart.
// Verifies the signature with STRIPE_WEBHOOK_SECRET, and on
// checkout.session.completed: marks the order paid, stores the buyer's
// email + shipping address, decrements mirror quantities (so the item
// disappears from both storefronts immediately), and emails Todd the
// packing/delist summary. checkout.session.expired marks the order
// canceled so pending rows don't accumulate.

import { serviceShortLabel } from "@/lib/fia/shipping";
import { NextRequest, NextResponse } from "next/server";
import Stripe from "stripe";
import { recordRedemption } from "@/lib/shop/coupons";
import { eq, sql, and, inArray } from "drizzle-orm";
import { db } from "@/db";
import { tesOrders, tesOrderItems, ebayListings } from "@/db/schema";
import { closeHipForItems } from "@/lib/hip/close";
import { revalidateStorefront } from "@/lib/storefront-cache";
import { giftAmountsForOrder, giftOnExpired, giftOnPaid } from "@/lib/gift/checkout";
import { cardsForOrder } from "@/lib/gift/ledger";
import { dollars, showGiftCode } from "@/lib/gift/core";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

type ShippingShapes = {
  collected_information?: {
    shipping_details?: { name?: string | null; address?: object | null };
  };
  shipping_details?: { name?: string | null; address?: object | null };
};

const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

async function notifyTodd(orderId: string): Promise<void> {
  try {
    const apiKey = process.env.RESEND_API_KEY ?? process.env.AUTH_RESEND_KEY;
    const from = process.env.AUTH_EMAIL_FROM;
    const to = process.env.ADMIN_EMAIL;
    if (!apiKey || !from || !to) return;

    const [order] = await db
      .select()
      .from(tesOrders)
      .where(eq(tesOrders.id, orderId))
      .limit(1);
    if (!order) return;
    const items = await db
      .select()
      .from(tesOrderItems)
      .where(eq(tesOrderItems.orderId, orderId));

    const addr = order.shippingAddress as Record<string, string> | null;
    const addressText = addr
      ? [addr.line1, addr.line2, `${addr.city}, ${addr.state} ${addr.postal_code}`]
          .filter(Boolean)
          .join("<br/>")
      : "(no address on file)";

    // Phase FIA-SHOP-1: the same webhook serves foundinalabama.com orders.
    const isFia = order.source === "fia";
    const isRnr = order.source === "rnr";
    const siteTag = isFia ? "FIA" : isRnr ? "R&R" : "TES";
    const siteName = isFia ? "Found in Alabama" : isRnr ? "Revelry &amp; Reverence" : "Ephemeral State";
    // R&R orders are priced by weight too (same engine as FIA).
    const shipNote = isFia || isRnr
      ? `${serviceShortLabel(order.shipService)}, ${order.packageWeightOz ?? "?"} oz quoted`
      : `ship class: ${order.governingShipClass}${order.governingShipClass === "flat" ? " (stamped 12×15 flat)" : ""}`;

    // GIFT-1: certificates bought in this order, and what certificates paid.
    const bought = await cardsForOrder(orderId).catch(() => []);
    const { paid: giftPaid, bought: giftBought } = await giftAmountsForOrder(orderId);
    const toMail = bought.filter((c) => c.delivery === "mail" && c.status !== "held");
    const heldTag = bought.some((c) => c.status === "held") ? " — HELD FOR REVIEW" : "";
    const giftHtml =
      (bought.length
        ? `<p><strong>Gift certificate${bought.length === 1 ? "" : "s"} sold:</strong><br/>${bought
            .map((c) => {
              const m = (c.mailTo ?? {}) as Record<string, string | null>;
              const where =
                c.delivery === "mail"
                  ? `PRINT AND MAIL to ${esc([m.name, m.line1, m.line2, `${m.city ?? ""}, ${m.state ?? ""} ${m.zip ?? ""}`].filter(Boolean).join(", "))}`
                  : c.sendOn
                  ? `emails to ${esc(c.recipientEmail ?? "")} on ${c.sendOn}`
                  : `emailed to ${esc(c.recipientEmail ?? "")}`;
              const held = c.status === "held" ? ` — <strong>HELD FOR REVIEW, nothing sent yet</strong> (${esc(c.note ?? "")})` : "";
              return `${dollars(c.amountCents)} for ${esc(c.recipientName ?? "")} — ${where} — ${showGiftCode(c.code)}${held}`;
            })
            .join("<br/>")}<br/><a href="https://www.foundinalabama.com/admin/gift-cards">/admin/gift-cards</a></p>`
        : "") + (giftPaid > 0 ? `<p>Paid with a gift certificate: <strong>$${giftPaid.toFixed(2)}</strong> of the total (the card was charged the rest).</p>` : "");

    const rows = items
      .map(
        (i) =>
          `<tr><td style="padding:4px 8px">${i.quantity}×</td><td style="padding:4px 8px">${i.title}</td><td style="padding:4px 8px">${i.sku ?? ""}</td><td style="padding:4px 8px">${i.shipClass}</td><td style="padding:4px 8px">$${i.unitPrice}</td><td style="padding:4px 8px"><a href="https://www.ebay.com/itm/${i.itemId}">${i.itemId}</a></td></tr>`
      )
      .join("");

    await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to,
        subject:
          items.length === 0
            ? `${siteTag} gift certificate sold — $${giftBought.toFixed(2)}${toMail.length ? " — PRINT AND MAIL" : ""}${heldTag}`
            : `${siteTag} order — $${order.total} (${items.length} item${items.length === 1 ? "" : "s"}) — DELIST IN NIFTY${toMail.length ? " — AND MAIL A GIFT CERTIFICATE" : ""}${heldTag}`,
        html:
          items.length === 0
            ? `<h2>${siteName}: gift certificate sold</h2>
<p><strong>${order.shippingName ?? ""}</strong> &lt;${order.email ?? ""}&gt;</p>
${giftHtml}
<p>Nothing to pack or delist.</p>`
            : `<h2>New ${siteName} order</h2>
<p><strong>${order.shippingName ?? ""}</strong> &lt;${order.email ?? ""}&gt;<br/>${addressText}</p>
<table border="0" cellspacing="0">${rows}</table>
<p>Subtotal $${order.subtotal} · Shipping $${order.shipping}${order.freeShipping ? " (free)" : ""} · <strong>Total $${order.total}</strong> · ${shipNote}</p>
${giftHtml}
<p><strong>Next:</strong> delist these items in Nifty (delist everywhere), then mark the order handled at
<a href="https://www.foundinalabama.com/admin/tes-orders">/admin/tes-orders</a>.</p>`,
      }),
    });
  } catch (err) {
    // Notification failures must never fail the webhook.
    console.error("[tes webhook] notify failed", err);
  }
}

export async function POST(req: NextRequest) {
  const secretKey = process.env.STRIPE_SECRET_KEY;
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secretKey || !webhookSecret) {
    return NextResponse.json({ error: "Not configured" }, { status: 503 });
  }

  const stripe = new Stripe(secretKey);
  const signature = req.headers.get("stripe-signature");
  const payload = await req.text();

  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(payload, signature ?? "", webhookSecret);
  } catch (err) {
    return NextResponse.json(
      { error: `Signature verification failed: ${(err as Error).message}` },
      { status: 400 }
    );
  }

  if (
    event.type === "checkout.session.completed" ||
    event.type === "checkout.session.expired"
  ) {
    const session = event.data.object as Stripe.Checkout.Session;
    const orderId =
      (session.metadata?.tesOrderId as string | undefined) ??
      session.client_reference_id ??
      null;
    if (!orderId) return NextResponse.json({ received: true });

    if (event.type === "checkout.session.expired") {
      await db
        .update(tesOrders)
        .set({ status: "canceled" })
        .where(eq(tesOrders.id, orderId));
      // GIFT-1: give back any gift certificate money this checkout was
      // holding (does nothing for an order without one).
      await giftOnExpired(orderId).catch((err) => console.error("[stripe-webhook] gift release failed", err));
      return NextResponse.json({ received: true });
    }

    // Paid. Idempotency: only act on the pending → paid transition.
    const updated = await db
      .update(tesOrders)
      .set({
        status: "paid",
        paidAt: new Date(),
        stripePaymentIntentId:
          typeof session.payment_intent === "string"
            ? session.payment_intent
            : session.payment_intent?.id ?? null,
        email: session.customer_details?.email ?? null,
        // Shipping details moved between Stripe API versions
        // (shipping_details → collected_information.shipping_details);
        // read both shapes defensively.
        shippingName:
          (session as unknown as ShippingShapes).collected_information
            ?.shipping_details?.name ??
          (session as unknown as ShippingShapes).shipping_details?.name ??
          session.customer_details?.name ??
          null,
        shippingAddress:
          (session as unknown as ShippingShapes).collected_information
            ?.shipping_details?.address ??
          (session as unknown as ShippingShapes).shipping_details?.address ??
          session.customer_details?.address ??
          null,
      })
      .where(sql`${tesOrders.id} = ${orderId} AND ${tesOrders.status} = 'pending'`)
      .returning({ id: tesOrders.id });

    if (updated.length > 0) {
      // Decrement mirror quantities so both storefronts drop the items
      // immediately (the delta sync will confirm once Nifty ends them).
      const items = await db
        .select()
        .from(tesOrderItems)
        .where(eq(tesOrderItems.orderId, orderId));
      for (const it of items) {
        await db
          .update(ebayListings)
          .set({
            quantity: sql`GREATEST(0, COALESCE(${ebayListings.quantity}, 0) - ${it.quantity})`,
            lastSyncedAt: new Date(),
          })
          .where(eq(ebayListings.itemId, it.itemId));
      }
      // Phase HIP-2: a site sale takes the item off HipPostcard right
      // away (only lines that are now sold out; best-effort).
      // (An order of gift certificates alone has no items.)
      const soldOut = items.length === 0 ? [] : await db
        .select({ itemId: ebayListings.itemId })
        .from(ebayListings)
        .where(
          and(
            inArray(ebayListings.itemId, items.map((i) => i.itemId)),
            sql`COALESCE(${ebayListings.quantity}, 0) <= 0`
          )
        );
      if (soldOut.length > 0) {
        await closeHipForItems(soldOut.map((r) => r.itemId), "tes-webhook");
      }
      // Sold items leave both storefronts' cached pages now, not at the
      // next 10-minute ISR window.
      if (items.length > 0) revalidateStorefront("site order paid");
      if (session.metadata?.gift === "1") {
        // GIFT-1: this order bought or spent a gift certificate. The
        // discount Stripe shows is the app's own sum (coupon + certificate),
        // already recorded on the order, so recordRedemption must not run.
        await giftOnPaid(stripe, session, orderId);
      } else if ((session.total_details?.amount_discount ?? 0) > 0) {
        // COUPON-1: an invoice code used at checkout — record the discount
        // (before notifyTodd so the email shows the paid total).
        await recordRedemption(stripe, session.id, orderId).catch((err) =>
          console.error("[stripe-webhook] coupon record failed", err)
        );
      }
      await notifyTodd(orderId);
    }
  }

  return NextResponse.json({ received: true });
}
