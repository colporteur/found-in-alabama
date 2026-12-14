// Gift certificates (GIFT-1): the ledger. gift_cards.balance_cents is what
// can be spent right now; every change to it is one SQL statement that also
// writes a gift_card_tx row, so two checkouts open at once (two tabs, or
// two of the stores) can never spend the same money twice.
//
// Life of a redemption: hold (checkout opened) → redeem (paid) or released
// (checkout abandoned or expired). A hold that is never settled is released
// by releaseExpiredHolds.

import { sql } from "drizzle-orm";
import { db } from "@/db";
import { cleanGiftCode, giftExpiry, newGiftCode, type GiftPurchase, type GiftSite } from "./core";

type Row = Record<string, unknown>;
async function rows(q: ReturnType<typeof sql>): Promise<Row[]> {
  const res = (await db.execute(q)) as { rows?: Row[] };
  return res.rows ?? [];
}
// Timestamps are stored as UTC without a zone; read them back as UTC.
const iso = (v: unknown): string | null =>
  v == null ? null : v instanceof Date ? v.toISOString() : /Z$|[+-]\d\d:?\d\d$/.test(String(v)) ? new Date(String(v)).toISOString() : new Date(`${String(v).replace(" ", "T")}Z`).toISOString();

/** How long an open checkout keeps its hold. Stripe sessions made with a
 *  certificate are set to expire in 30 minutes, so this outlasts them. */
export const HOLD_MINUTES = 45;

export type GiftCard = {
  id: string;
  code: string;
  site: GiftSite;
  amountCents: number;
  balanceCents: number;
  status: "pending" | "active" | "held" | "void";
  buyerName: string | null;
  buyerEmail: string | null;
  recipientName: string | null;
  recipientEmail: string | null;
  fromName: string | null;
  message: string | null;
  delivery: "email" | "mail";
  mailTo: Record<string, string | null> | null;
  sendOn: string | null;
  sourceOrderId: string | null;
  issuedAt: string | null;
  expiresAt: string | null;
  recipientSentAt: string | null;
  buyerSentAt: string | null;
  mailedAt: string | null;
  /** Why it is held or was voided. */
  note: string | null;
  /** How the code's email fared (migration 0075): delivered, bounced, … */
  deliveryStatus: string | null;
  bouncedAt: string | null;
};

export function toCard(r: Row): GiftCard {
  return {
    id: String(r.id),
    code: String(r.code),
    site: r.site as GiftSite,
    amountCents: Number(r.amount_cents),
    balanceCents: Number(r.balance_cents),
    status: r.status as GiftCard["status"],
    buyerName: (r.buyer_name as string | null) ?? null,
    buyerEmail: (r.buyer_email as string | null) ?? null,
    recipientName: (r.recipient_name as string | null) ?? null,
    recipientEmail: (r.recipient_email as string | null) ?? null,
    fromName: (r.from_name as string | null) ?? null,
    message: (r.message as string | null) ?? null,
    delivery: r.delivery === "mail" ? "mail" : "email",
    mailTo: (r.mail_to as GiftCard["mailTo"]) ?? null,
    sendOn: r.send_on == null ? null : r.send_on instanceof Date ? r.send_on.toISOString().slice(0, 10) : String(r.send_on).slice(0, 10),
    sourceOrderId: (r.source_order_id as string | null) ?? null,
    issuedAt: iso(r.issued_at),
    expiresAt: iso(r.expires_at),
    recipientSentAt: iso(r.recipient_sent_at),
    buyerSentAt: iso(r.buyer_sent_at),
    mailedAt: iso(r.mailed_at),
    note: (r.note as string | null) ?? null,
    deliveryStatus: (r.delivery_status as string | null) ?? null,
    bouncedAt: iso(r.bounced_at),
  };
}

/** False until migration 0074 has run, so pages can hide the feature. */
export async function giftReady(): Promise<boolean> {
  const [r] = await rows(sql`SELECT to_regclass('public.gift_cards') IS NOT NULL AS ok`);
  return !!r?.ok;
}

// ─── buying ─────────────────────────────────────────────────────────────────

/** Checkout opened with a certificate in the cart: a row that is worth
 *  nothing until the order is paid (status pending, balance 0). */
export async function createPendingCard(p: GiftPurchase, orderId: string): Promise<GiftCard> {
  for (let attempt = 0; ; attempt++) {
    const code = newGiftCode();
    const saved = await rows(sql`
      INSERT INTO gift_cards (code, site, amount_cents, balance_cents, status, recipient_name, recipient_email,
                              from_name, message, delivery, mail_to, send_on, source_order_id)
      VALUES (${code}, ${p.site}, ${p.amountCents}::int, 0, 'pending', ${p.recipientName}, ${p.recipientEmail},
              ${p.fromName}, ${p.message}, ${p.delivery}, ${p.mailTo ? JSON.stringify(p.mailTo) : null}::jsonb,
              ${p.sendOn}::date, ${orderId}::uuid)
      ON CONFLICT (code) DO NOTHING RETURNING *`);
    if (saved.length) return toCard(saved[0]);
    if (attempt >= 4) throw new Error("Could not make a gift certificate code.");
  }
}

/** The order was paid: every pending certificate it bought becomes real
 *  money. Safe to call twice (a Stripe webhook can repeat): only pending
 *  rows change. Expiry runs from the send date when one was chosen. */
export async function activateCardsForOrder(
  orderId: string,
  buyer: { name: string | null; email: string | null },
  now: Date = new Date(),
  /** A reason puts the certificates on hold for Todd to look at: the money
   *  is on them, but they cannot be spent and nothing is emailed yet. */
  holdReason: string | null = null
): Promise<GiftCard[]> {
  const pending = await rows(sql`SELECT id, send_on FROM gift_cards WHERE source_order_id = ${orderId}::uuid AND status = 'pending'`);
  const out: GiftCard[] = [];
  for (const p of pending) {
    const day = p.send_on == null ? null : p.send_on instanceof Date ? p.send_on.toISOString().slice(0, 10) : String(p.send_on).slice(0, 10);
    const from = day ? new Date(Math.max(now.getTime(), Date.parse(`${day}T12:00:00Z`))) : now;
    const done = await rows(sql`
      WITH c AS (
        UPDATE gift_cards SET status = ${holdReason ? "held" : "active"}, note = ${holdReason}, balance_cents = amount_cents,
               issued_at = ${now.toISOString()}::timestamptz,
               expires_at = ${giftExpiry(from).toISOString()}::timestamptz, buyer_name = ${buyer.name}, buyer_email = ${buyer.email}
        WHERE id = ${String(p.id)}::uuid AND status = 'pending' RETURNING *
      ), t AS (
        INSERT INTO gift_card_tx (card_id, kind, amount_cents, order_id) SELECT id, 'issue', amount_cents, ${orderId}::uuid FROM c
      )
      SELECT * FROM c`);
    if (done.length) out.push(toCard(done[0]));
  }
  return out;
}

/** Checkout abandoned: the never-paid rows go. */
export async function dropPendingCardsForOrder(orderId: string): Promise<void> {
  await db.execute(sql`DELETE FROM gift_cards WHERE source_order_id = ${orderId}::uuid AND status = 'pending'`);
}

// ─── looking one up ─────────────────────────────────────────────────────────

export type GiftLookup =
  | { ok: true; card: GiftCard }
  | { ok: false; reason: "unknown" | "not_active" | "expired" | "empty" };

/** A code someone typed in the cart. "unknown" covers both a code that was
 *  never issued and one not paid for yet. */
export async function lookupGiftCode(raw: string | null | undefined, now: Date = new Date()): Promise<GiftLookup> {
  const code = cleanGiftCode(raw);
  if (!code) return { ok: false, reason: "unknown" };
  await releaseExpiredHolds(now);
  const [r] = await rows(sql`SELECT * FROM gift_cards WHERE code = ${code}`);
  if (!r || r.status === "pending") return { ok: false, reason: "unknown" };
  const card = toCard(r);
  if (card.status !== "active") return { ok: false, reason: "not_active" };
  if (card.expiresAt && Date.parse(card.expiresAt) <= now.getTime()) return { ok: false, reason: "expired" };
  if (card.balanceCents <= 0) return { ok: false, reason: "empty" };
  return { ok: true, card };
}

export async function cardsForOrder(orderId: string): Promise<GiftCard[]> {
  return (await rows(sql`SELECT * FROM gift_cards WHERE source_order_id = ${orderId}::uuid ORDER BY created_at`)).map(toCard);
}

// ─── spending ───────────────────────────────────────────────────────────────

/** Sets money aside for an open checkout. False when the certificate no
 *  longer has that much (someone else got there first), is not active, or
 *  has expired; nothing changes in that case. */
export async function holdForOrder(cardId: string, cents: number, orderId: string, now: Date = new Date()): Promise<boolean> {
  if (!(Number.isInteger(cents) && cents > 0)) return false;
  const until = new Date(now.getTime() + HOLD_MINUTES * 60_000);
  const done = await rows(sql`
    WITH c AS (
      UPDATE gift_cards SET balance_cents = balance_cents - ${cents}::int
      WHERE id = ${cardId}::uuid AND status = 'active' AND balance_cents >= ${cents}::int
        AND (expires_at IS NULL OR expires_at > ${now.toISOString()}::timestamptz)
      RETURNING id
    )
    INSERT INTO gift_card_tx (card_id, kind, amount_cents, order_id, hold_expires_at)
    SELECT id, 'hold', ${cents}::int, ${orderId}::uuid, ${until.toISOString()}::timestamptz FROM c
    RETURNING id`);
  return done.length > 0;
}

/** The order was paid: its holds become redemptions. Returns the cents the
 *  certificates paid. A hold that was already released (the buyer paid
 *  after the hold ran out) is taken again if the money is still there. */
export async function redeemHoldsForOrder(orderId: string): Promise<number> {
  const kept = await rows(sql`
    UPDATE gift_card_tx SET kind = 'redeem', hold_expires_at = NULL, at = now()
    WHERE order_id = ${orderId}::uuid AND kind = 'hold' RETURNING amount_cents`);
  let total = kept.reduce((a, r) => a + Number(r.amount_cents), 0);
  const late = await rows(sql`SELECT id, card_id, amount_cents FROM gift_card_tx WHERE order_id = ${orderId}::uuid AND kind = 'released'`);
  for (const l of late) {
    const again = await rows(sql`
      WITH c AS (
        UPDATE gift_cards SET balance_cents = balance_cents - ${Number(l.amount_cents)}::int
        WHERE id = ${String(l.card_id)}::uuid AND balance_cents >= ${Number(l.amount_cents)}::int RETURNING id
      )
      UPDATE gift_card_tx SET kind = 'redeem', at = now(), note = 'paid after the hold ran out'
      WHERE id = ${String(l.id)}::uuid AND kind = 'released' AND EXISTS (SELECT 1 FROM c) RETURNING amount_cents`);
    if (again.length) total += Number(again[0].amount_cents);
    else console.error("[gift] order paid after its hold was released and the money was gone", orderId, l.id);
  }
  return total;
}

/** Checkout abandoned or expired: the held money goes back. */
export async function releaseHoldsForOrder(orderId: string): Promise<void> {
  await db.execute(sql`
    WITH r AS (
      UPDATE gift_card_tx SET kind = 'released', hold_expires_at = NULL
      WHERE order_id = ${orderId}::uuid AND kind = 'hold' RETURNING card_id, amount_cents
    )
    UPDATE gift_cards g SET balance_cents = g.balance_cents + s.cents
    FROM (SELECT card_id, sum(amount_cents)::int AS cents FROM r GROUP BY card_id) s
    WHERE g.id = s.card_id`);
}

/** Holds whose checkout never finished and never reported back. */
export async function releaseExpiredHolds(now: Date = new Date()): Promise<void> {
  await db.execute(sql`
    WITH r AS (
      UPDATE gift_card_tx SET kind = 'released', hold_expires_at = NULL
      WHERE kind = 'hold' AND hold_expires_at < ${now.toISOString()}::timestamptz RETURNING card_id, amount_cents
    )
    UPDATE gift_cards g SET balance_cents = g.balance_cents + s.cents
    FROM (SELECT card_id, sum(amount_cents)::int AS cents FROM r GROUP BY card_id) s
    WHERE g.id = s.card_id`);
}

/** What the certificates paid on an order (for the orders board and email). */
export async function giftPaidOnOrder(orderId: string): Promise<number> {
  const [r] = await rows(sql`SELECT COALESCE(sum(amount_cents), 0)::int AS cents FROM gift_card_tx WHERE order_id = ${orderId}::uuid AND kind = 'redeem'`);
  return Number(r?.cents ?? 0);
}

// ─── refunds ────────────────────────────────────────────────────────────────

export type RefundResult = { ok: true; card: GiftCard; orderId: string | null } | { ok: false; reason: "too_much" | "bad_amount" };

/**
 * Puts money an order took from a certificate back onto it (the order was
 * refunded or partly refunded). txId is the redemption row. The amount is
 * counted on that row, so the total put back can never pass what the order
 * took, however many times this runs. Refused (too_much) when it would,
 * and also when the certificate has been voided. Needs migration 0076.
 */
export async function refundToCard(txId: string, cents: number, note: string | null = null): Promise<RefundResult> {
  if (!(Number.isInteger(cents) && cents > 0)) return { ok: false, reason: "bad_amount" };
  const done = await rows(sql`
    WITH r AS (
      UPDATE gift_card_tx t SET refunded_cents = t.refunded_cents + ${cents}::int
      FROM gift_cards g
      WHERE t.id = ${txId}::uuid AND t.kind = 'redeem' AND g.id = t.card_id AND g.status IN ('active', 'held')
        AND t.refunded_cents + ${cents}::int <= t.amount_cents
      RETURNING t.card_id, t.order_id
    ), c AS (
      UPDATE gift_cards g SET balance_cents = g.balance_cents + ${cents}::int FROM r WHERE g.id = r.card_id RETURNING g.*
    ), i AS (
      INSERT INTO gift_card_tx (card_id, kind, amount_cents, order_id, note)
      SELECT card_id, 'refund', ${cents}::int, order_id, ${note}::text FROM r
    )
    SELECT c.*, (SELECT order_id FROM r) AS refund_order_id FROM c`);
  if (!done.length) return { ok: false, reason: "too_much" };
  return { ok: true, card: toCard(done[0]), orderId: (done[0].refund_order_id as string | null) ?? null };
}

export type GiftRedemption = {
  txId: string;
  at: string | null;
  amountCents: number;
  refundedCents: number;
  card: { id: string; code: string; status: GiftCard["status"]; balanceCents: number };
  order: { id: string; source: string; email: string | null; name: string | null; total: number; giftPaid: number; paymentIntent: string | null } | null;
};

/** Recent orders that a certificate paid for (or part paid), newest first.
 *  Empty before migration 0076. */
export async function recentRedemptions(limit = 40): Promise<GiftRedemption[]> {
  let found: Row[];
  try {
    found = await rows(sql`
      SELECT t.id, t.at, t.amount_cents, t.refunded_cents, g.id AS card_id, g.code, g.status, g.balance_cents,
             o.id AS order_id, o.source, o.email, o.shipping_name, o.total, o.gift_paid, o.stripe_payment_intent_id
      FROM gift_card_tx t JOIN gift_cards g ON g.id = t.card_id LEFT JOIN tes_orders o ON o.id = t.order_id
      WHERE t.kind = 'redeem' ORDER BY t.at DESC LIMIT ${limit}`);
  } catch {
    return [];
  }
  return found.map((r) => ({
    txId: String(r.id),
    at: iso(r.at),
    amountCents: Number(r.amount_cents),
    refundedCents: Number(r.refunded_cents),
    card: { id: String(r.card_id), code: String(r.code), status: r.status as GiftCard["status"], balanceCents: Number(r.balance_cents) },
    order: r.order_id
      ? { id: String(r.order_id), source: String(r.source), email: (r.email as string | null) ?? null, name: (r.shipping_name as string | null) ?? null, total: Number(r.total), giftPaid: Number(r.gift_paid ?? 0), paymentIntent: (r.stripe_payment_intent_id as string | null) ?? null }
      : null,
  }));
}

// ─── admin ──────────────────────────────────────────────────────────────────

/** Voids a certificate (chargeback, lost in the mail and reissued, fraud).
 *  Whatever was left on it is written off in the record. */
export async function voidCard(cardId: string, note: string): Promise<boolean> {
  const done = await rows(sql`
    WITH old AS (SELECT id, balance_cents FROM gift_cards WHERE id = ${cardId}::uuid AND status <> 'void' FOR UPDATE),
    c AS (UPDATE gift_cards g SET status = 'void', balance_cents = 0, note = ${note} FROM old WHERE g.id = old.id RETURNING g.id)
    INSERT INTO gift_card_tx (card_id, kind, amount_cents, note) SELECT old.id, 'void', old.balance_cents, ${note}::text FROM old, c RETURNING id`);
  return done.length > 0;
}

/** Puts a certificate on hold: it keeps its money but cannot be spent, and
 *  its email (if it has not gone) waits. */
export async function holdCard(cardId: string, note: string): Promise<boolean> {
  const done = await rows(sql`UPDATE gift_cards SET status = 'held', note = ${note} WHERE id = ${cardId}::uuid AND status = 'active' RETURNING id`);
  return done.length > 0;
}

/** Takes a certificate off hold. The caller sends any email that waited. */
export async function releaseCard(cardId: string): Promise<GiftCard | null> {
  const done = await rows(sql`UPDATE gift_cards SET status = 'active', note = NULL WHERE id = ${cardId}::uuid AND status = 'held' RETURNING *`);
  return done.length ? toCard(done[0]) : null;
}

/** A printed certificate went in the mail. Null when it already had, or
 *  is not a mailed one. */
export async function markMailed(cardId: string): Promise<GiftCard | null> {
  const done = await rows(sql`UPDATE gift_cards SET mailed_at = now() WHERE id = ${cardId}::uuid AND delivery = 'mail' AND status = 'active' AND mailed_at IS NULL RETURNING *`);
  return done.length ? toCard(done[0]) : null;
}

/** Printed certificates waiting to be mailed, oldest first. */
export async function cardsToMail(): Promise<GiftCard[]> {
  return (await rows(sql`SELECT * FROM gift_cards WHERE status = 'active' AND delivery = 'mail' AND mailed_at IS NULL ORDER BY issued_at`)).map(toCard);
}

export async function cardsByIds(ids: string[]): Promise<GiftCard[]> {
  const ok = ids.filter((i) => /^[0-9a-f-]{36}$/i.test(i)).slice(0, 60);
  if (!ok.length) return [];
  return (await rows(sql`SELECT * FROM gift_cards WHERE id IN (${sql.join(ok.map((i) => sql`${i}::uuid`), sql`, `)}) AND status <> 'pending' ORDER BY issued_at`)).map(toCard);
}

/** Money owed to certificate holders right now, holds included. */
export async function outstandingCents(): Promise<number> {
  const [r] = await rows(sql`
    SELECT (COALESCE((SELECT sum(balance_cents) FROM gift_cards WHERE status IN ('active', 'held')), 0)
          + COALESCE((SELECT sum(amount_cents) FROM gift_card_tx WHERE kind = 'hold'), 0))::int AS cents`);
  return Number(r?.cents ?? 0);
}
