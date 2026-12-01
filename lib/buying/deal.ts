// The buying board's records (WE-BUY-2): the offer Todd made, the price
// agreed, who pays shipping, tracking, the dates, and each payment he has
// made. Raw SQL against buy_offers / buy_payments; quiet until migration
// 0068 has run.
//
// Everything here is Todd writing down what he did. It sends no money, no
// offer and no message, and it is not exposed to the connector.

import { sql } from "drizzle-orm";
import { db } from "@/db";
import { PAY_PREFS, isBuySite, type BuySite, type PayPref } from "./core";
import { SHIP_PAYERS, advance, centralDay, dayField, isClosed, isStage, moneyField, owed, type ShipPayer, type Stage } from "./deal-core";

type R = Record<string, unknown>;
const rows = async (q: ReturnType<typeof sql>) => ((await db.execute(q)) as unknown as { rows?: R[] }).rows ?? [];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const str = (v: unknown) => (v == null || v === "" ? null : String(v));
const money = (v: unknown) => (v == null || v === "" ? null : Number(v).toFixed(2));
const iso = (v: unknown): string | null => (v == null ? null : v instanceof Date ? v.toISOString() : `${String(v).replace(" ", "T")}Z`);

let readyCache: boolean | null = null;
/** Has migration 0068 run? */
export async function dealReady(): Promise<boolean> {
  if (readyCache) return true;
  try {
    await db.execute(sql`SELECT offer_amount FROM buy_offers LIMIT 1`);
    await db.execute(sql`SELECT 1 FROM buy_payments LIMIT 1`);
    readyCache = true;
  } catch {
    return false;
  }
  return true;
}

export type Payment = { id: string; amount: string; method: PayPref | null; note: string | null; paidOn: string };

export type Deal = {
  id: string;
  site: BuySite;
  caseId: string | null;
  stage: Stage;
  sellerName: string;
  sellerEmail: string;
  place: string | null;
  description: string;
  thumbUrl: string | null;
  askingPrice: string | null;
  shippingIncluded: boolean | null;
  payPref: PayPref | null;
  handover: string | null;
  offerAmount: string | null;
  agreedAmount: string | null;
  shippingPayer: ShipPayer | null;
  shippingCost: string | null;
  trackingNumber: string | null;
  carrier: string | null;
  meetAt: string | null;
  movingDay: string | null;
  receivedDay: string | null;
  note: string | null;
  submittedAt: string | null;
  stageAt: string | null;
  payments: Payment[];
};

// Dates come back as text so no time zone can shift them by a day.
const SELECT = sql`
  SELECT b.id, b.site, b.case_id, b.status, b.seller_name, b.seller_email, b.seller_city, b.seller_state, b.seller_zip, b.description,
         b.photos->0->>'url' AS thumb_url, b.asking_price, b.shipping_included, b.pay_pref, b.handover,
         b.offer_amount, b.agreed_amount, b.shipping_payer, b.shipping_cost, b.tracking_number, b.carrier, b.meet_at,
         to_char(b.moving_on, 'YYYY-MM-DD') AS moving_day, to_char(b.received_on, 'YYYY-MM-DD') AS received_day,
         b.deal_note, b.submitted_at, b.stage_at,
         COALESCE((SELECT json_agg(json_build_object('id', p.id, 'amount', p.amount, 'method', p.method, 'note', p.note, 'paidOn', to_char(p.paid_on, 'YYYY-MM-DD')) ORDER BY p.paid_on, p.created_at)
                   FROM buy_payments p WHERE p.offer_id = b.id), '[]'::json) AS payments
  FROM buy_offers b`;

function toDeal(r: R): Deal {
  const pays = (typeof r.payments === "string" ? JSON.parse(r.payments) : r.payments) as R[] | null;
  const place = [[str(r.seller_city), str(r.seller_state)].filter(Boolean).join(", "), str(r.seller_zip)].filter(Boolean).join(" ") || null;
  const thumb = str(r.thumb_url);
  return {
    id: String(r.id),
    site: isBuySite(r.site) ? r.site : "fia",
    caseId: str(r.case_id),
    stage: isStage(r.status) ? r.status : "new",
    sellerName: String(r.seller_name ?? ""),
    sellerEmail: String(r.seller_email ?? ""),
    place,
    description: String(r.description ?? ""),
    thumbUrl: thumb && /^https:\/\//.test(thumb) ? thumb : null,
    askingPrice: money(r.asking_price),
    shippingIncluded: r.shipping_included == null ? null : !!r.shipping_included,
    payPref: (PAY_PREFS as readonly string[]).includes(String(r.pay_pref)) ? (r.pay_pref as PayPref) : null,
    handover: str(r.handover),
    offerAmount: money(r.offer_amount),
    agreedAmount: money(r.agreed_amount),
    shippingPayer: (SHIP_PAYERS as readonly string[]).includes(String(r.shipping_payer)) ? (r.shipping_payer as ShipPayer) : null,
    shippingCost: money(r.shipping_cost),
    trackingNumber: str(r.tracking_number),
    carrier: str(r.carrier),
    meetAt: str(r.meet_at),
    movingDay: str(r.moving_day),
    receivedDay: str(r.received_day),
    note: str(r.deal_note),
    submittedAt: iso(r.submitted_at),
    stageAt: iso(r.stage_at),
    payments: (pays ?? []).map((p) => ({ id: String(p.id), amount: Number(p.amount).toFixed(2), method: (PAY_PREFS as readonly string[]).includes(String(p.method)) ? (p.method as PayPref) : null, note: str(p.note), paidOn: String(p.paidOn) })),
  };
}

export async function dealForCase(caseId: string): Promise<Deal | null> {
  if (!UUID.test(caseId) || !(await dealReady())) return null;
  const [r] = await rows(sql`${SELECT} WHERE b.case_id = ${caseId}::uuid LIMIT 1`);
  return r ? toDeal(r) : null;
}

export async function getDeal(id: string): Promise<Deal | null> {
  if (!UUID.test(id) || !(await dealReady())) return null;
  const [r] = await rows(sql`${SELECT} WHERE b.id = ${id}::uuid LIMIT 1`);
  return r ? toDeal(r) : null;
}

/** Every submission that reached the inbox, newest first. Closed ones older than `closedDays` are left out. */
export async function listDeals(closedDays = 120): Promise<Deal[]> {
  if (!(await dealReady())) return [];
  const res = await rows(sql`
    ${SELECT}
    WHERE b.status <> 'pending'
      AND (b.status NOT IN ('paid', 'declined', 'withdrawn') OR COALESCE(b.stage_at, b.submitted_at) > now() - make_interval(days => ${closedDays}))
    ORDER BY b.submitted_at DESC NULLS LAST
    LIMIT 300`);
  return res.map(toDeal);
}

export type DealResult = { ok: true; deal: Deal } | { ok: false; error: string };

/** A closed deal's conversation leaves "Needs reply"; a seller writing again reopens it. */
async function resolveCase(caseId: string | null, who: string): Promise<void> {
  if (!caseId) return;
  await db.execute(sql`UPDATE comms_cases SET state = 'resolved', resolved_at = now(), updated_by = ${who}, updated_at = now() WHERE id = ${caseId}::uuid AND state <> 'resolved'`);
}

async function setStage(d: Deal, stage: Stage, who: string): Promise<void> {
  if (stage === d.stage) return;
  await db.execute(sql`UPDATE buy_offers SET status = ${stage}, stage_at = now(), updated_at = now() WHERE id = ${d.id}::uuid`);
  if (isClosed(stage)) await resolveCase(d.caseId, who);
}

/** Once delivered and fully paid, the deal is done. */
async function settle(id: string, who: string): Promise<void> {
  const d = await getDeal(id);
  if (!d || d.stage !== "received") return;
  if (owed(d.agreedAmount, d.payments.map((p) => p.amount))?.settled) await setStage(d, "paid", who);
}

/**
 * Write down what happened on a deal. Only the fields present in `raw` are
 * touched. A fact that implies a stage moves the deal forward to it (an
 * offer amount → Offer sent, an agreed price → Agreed, tracking or a meeting
 * place → Label sent / pickup set, a moving date → On its way, a received
 * date → Received). `stage` sets the stage outright, in either direction.
 */
export async function updateDeal(id: string, raw: Record<string, unknown>, who: string): Promise<DealResult> {
  const d = await getDeal(id);
  if (!d) return { ok: false, error: "That submission wasn't found." };
  const has = (k: string) => Object.prototype.hasOwnProperty.call(raw, k);
  let stage = d.stage;
  const sets: ReturnType<typeof sql>[] = [];

  for (const [key, col, to] of [["offerAmount", "offer_amount", "offer_sent"], ["agreedAmount", "agreed_amount", "agreed"], ["shippingCost", "shipping_cost", null]] as const) {
    if (!has(key)) continue;
    const v = moneyField(raw[key]);
    if (v === undefined) return { ok: false, error: "Enter amounts as dollars, like 150 or 150.50." };
    sets.push(sql`${sql.raw(col)} = ${v}`);
    if (v && to) stage = advance(stage, to);
  }
  if (has("shippingPayer")) {
    const v = (SHIP_PAYERS as readonly string[]).includes(String(raw.shippingPayer)) ? String(raw.shippingPayer) : null;
    sets.push(sql`shipping_payer = ${v}`);
  }
  for (const [key, col, max] of [["trackingNumber", "tracking_number", 60], ["carrier", "carrier", 30], ["meetAt", "meet_at", 300], ["note", "deal_note", 4000]] as const) {
    if (!has(key)) continue;
    const v = String(raw[key] ?? "").trim().slice(0, max) || null;
    sets.push(sql`${sql.raw(col)} = ${v}`);
    if (v && (key === "trackingNumber" || key === "meetAt")) stage = advance(stage, "arranged");
  }
  for (const [key, col, to] of [["movingDay", "moving_on", "in_transit"], ["receivedDay", "received_on", "received"]] as const) {
    if (!has(key)) continue;
    const v = dayField(raw[key]);
    if (v === undefined) return { ok: false, error: "That date didn't read as a date." };
    sets.push(sql`${sql.raw(col)} = ${v}::date`);
    if (v) stage = advance(stage, to);
  }
  if (has("stage")) {
    if (!isStage(raw.stage)) return { ok: false, error: "That isn't one of the stages." };
    stage = raw.stage;
  }
  if (sets.length) await db.execute(sql`UPDATE buy_offers SET ${sql.join(sets, sql`, `)}, updated_at = now() WHERE id = ${id}::uuid`);
  await setStage(d, stage, who);
  await settle(id, who);
  const after = await getDeal(id);
  return after ? { ok: true, deal: after } : { ok: false, error: "That submission wasn't found." };
}

/** Record a payment Todd has made. Refused above what is still owed, so a slip of the keys can't log a double payment. */
export async function addPayment(id: string, raw: Record<string, unknown>, who: string): Promise<DealResult> {
  const d = await getDeal(id);
  if (!d) return { ok: false, error: "That submission wasn't found." };
  const amount = moneyField(raw.amount);
  if (!amount || Number(amount) <= 0) return { ok: false, error: "Enter the amount you paid, like 50." };
  const o = owed(d.agreedAmount, d.payments.map((p) => p.amount));
  if (!o) return { ok: false, error: "Record the agreed price first, so the payment can be checked against it." };
  if (Number(amount) > Number(o.remaining) + 0.001) return { ok: false, error: `That is more than the $${o.remaining} still owed on an agreed price of $${d.agreedAmount}. Check the amount, or change the agreed price first.` };
  const paidOn = dayField(raw.paidOn) ?? centralDay();
  if (paidOn > centralDay()) return { ok: false, error: "A payment can't be dated in the future." };
  const method = (PAY_PREFS as readonly string[]).includes(String(raw.method)) ? String(raw.method) : null;
  const note = String(raw.note ?? "").trim().slice(0, 300) || null;
  await db.execute(sql`INSERT INTO buy_payments (offer_id, amount, method, note, paid_on, created_by) VALUES (${id}::uuid, ${amount}, ${method}, ${note}, ${paidOn}::date, ${who})`);
  await settle(id, who);
  const after = await getDeal(id);
  return after ? { ok: true, deal: after } : { ok: false, error: "That submission wasn't found." };
}

/** Take back a payment recorded by mistake. A deal it had closed as paid goes back to Received. */
export async function removePayment(id: string, paymentId: string, who: string): Promise<DealResult> {
  if (!UUID.test(paymentId)) return { ok: false, error: "That payment wasn't found." };
  const gone = await rows(sql`DELETE FROM buy_payments WHERE id = ${paymentId}::uuid AND offer_id = ${id}::uuid RETURNING id`);
  if (!gone.length) return { ok: false, error: "That payment wasn't found." };
  const d = await getDeal(id);
  if (!d) return { ok: false, error: "That submission wasn't found." };
  if (d.stage === "paid" && !owed(d.agreedAmount, d.payments.map((p) => p.amount))?.settled) await setStage(d, "received", who);
  const after = await getDeal(id);
  return after ? { ok: true, deal: after } : { ok: false, error: "That submission wasn't found." };
}
