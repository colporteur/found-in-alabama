// Gift certificates (GIFT-1): sending the emails (Resend, the same key as
// the order emails), from the store the certificate was bought on. A row
// is claimed before its email goes out and un-claimed if the send fails,
// so the webhook and the cron can both call this without sending twice,
// and a failed send is tried again by the cron.

import { sql } from "drizzle-orm";
import { db } from "@/db";
import { SITES } from "@/lib/sites";
import { brandFor } from "@/lib/tes/ship-notice";
import { centralDay } from "./core";
import { bounceAdminMail, bounceBuyerMail, buyerMail, mailedMail, recipientMail, refundMail, type GiftMail } from "./mail-core";
import type { GiftCard } from "./ledger";

type Row = Record<string, unknown>;
async function rows(q: ReturnType<typeof sql>): Promise<Row[]> {
  const res = (await db.execute(q)) as { rows?: Row[] };
  return res.rows ?? [];
}

/** Sends one email. id is Resend's id for it, kept so its delivery can be
 *  looked up later. */
async function sendOne(site: GiftCard["site"], to: string, m: GiftMail): Promise<{ ok: boolean; id: string | null }> {
  try {
    const apiKey = process.env.RESEND_API_KEY ?? process.env.AUTH_RESEND_KEY;
    if (!apiKey || !to) return { ok: false, id: null };
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: brandFor(site).from, to, reply_to: SITES[site].email, subject: m.subject, text: m.text, html: m.html }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      console.error(`[gift] email not sent (HTTP ${res.status})`);
      return { ok: false, id: null };
    }
    const json = (await res.json().catch(() => null)) as { id?: unknown } | null;
    return { ok: true, id: typeof json?.id === "string" ? json.id : null };
  } catch (err) {
    console.error("[gift] email failed", err instanceof Error ? err.message : err);
    return { ok: false, id: null };
  }
}
async function send(site: GiftCard["site"], to: string, m: GiftMail): Promise<boolean> {
  return (await sendOne(site, to, m)).ok;
}

/** Is this certificate's email due? Emailed ones only; a dated one waits
 *  for its day (US Central). */
export function recipientDue(c: Pick<GiftCard, "status" | "delivery" | "recipientEmail" | "recipientSentAt" | "sendOn">, today: string = centralDay()): boolean {
  return c.status === "active" && c.delivery === "email" && !!c.recipientEmail && !c.recipientSentAt && (!c.sendOn || c.sendOn <= today);
}

/** Emails the code to the recipient. force = send again (admin), even if
 *  it already went or its date has not come. */
export async function sendRecipientMail(card: GiftCard, opts: { force?: boolean; today?: string } = {}): Promise<boolean> {
  if (card.status !== "active" || !card.recipientEmail) return false;
  if (!opts.force) {
    if (!recipientDue(card, opts.today)) return false;
    const claimed = await rows(sql`UPDATE gift_cards SET recipient_sent_at = now() WHERE id = ${card.id}::uuid AND recipient_sent_at IS NULL RETURNING id`);
    if (!claimed.length) return false;
  }
  const { ok, id } = await sendOne(card.site, card.recipientEmail, recipientMail(card));
  if (ok) {
    // Remember which email this was and forget any earlier bounce. These
    // columns come from migration 0075; before it has run this is skipped.
    await db
      .execute(sql`
        UPDATE gift_cards SET recipient_email_id = ${id}, delivery_status = NULL, delivery_checked_at = NULL, bounced_at = NULL, bounce_alert_at = NULL
        WHERE id = ${card.id}::uuid`)
      .catch(() => {});
  }
  if (opts.force) {
    if (ok) await db.execute(sql`UPDATE gift_cards SET recipient_sent_at = now() WHERE id = ${card.id}::uuid`);
  } else if (!ok) {
    await db.execute(sql`UPDATE gift_cards SET recipient_sent_at = NULL WHERE id = ${card.id}::uuid`);
  }
  return ok;
}

/** One confirmation to the buyer for everything an order bought. */
export async function sendBuyerMail(cards: GiftCard[]): Promise<boolean> {
  const mine = cards.filter((c) => c.status === "active" && c.buyerEmail && !c.buyerSentAt);
  if (!mine.length) return false;
  const ids = sql.join(mine.map((c) => sql`${c.id}::uuid`), sql`, `);
  const claimed = await rows(sql`UPDATE gift_cards SET buyer_sent_at = now() WHERE id IN (${ids}) AND buyer_sent_at IS NULL RETURNING id`);
  const got = new Set(claimed.map((r) => String(r.id)));
  const list = mine.filter((c) => got.has(c.id));
  if (!list.length) return false;
  const ok = await send(list[0].site, list[0].buyerEmail!, buyerMail(list, list[0].buyerName));
  if (!ok) await db.execute(sql`UPDATE gift_cards SET buyer_sent_at = NULL WHERE id IN (${sql.join(list.map((c) => sql`${c.id}::uuid`), sql`, `)})`);
  return ok;
}

/** Tells the buyer a printed certificate went in the mail. */
export async function sendMailedNotice(card: GiftCard): Promise<boolean> {
  if (!card.buyerEmail) return false;
  return send(card.site, card.buyerEmail, mailedMail(card, card.buyerName));
}

/** The recipient's email bounced: tell the buyer and Todd. */
export async function sendBounceAlerts(card: GiftCard, status: string): Promise<void> {
  if (card.buyerEmail) await send(card.site, card.buyerEmail, bounceBuyerMail(card, card.buyerName));
  const admin = process.env.ADMIN_EMAIL;
  if (admin) await send(card.site, admin, bounceAdminMail(card, { name: card.buyerName, email: card.buyerEmail }, status));
}

/** Tells whoever spent the certificate that money went back onto it. */
export async function sendRefundNotice(card: GiftCard, to: string, name: string | null, refundCents: number): Promise<boolean> {
  return send(card.site, to, refundMail(card, refundCents, card.balanceCents, name));
}
