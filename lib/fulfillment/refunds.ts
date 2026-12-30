// Shipping refunds: the record of what Todd gives back when a buyer's
// separate orders went out in one package. Reads ship_orders, writes ONLY
// ship_refunds. Nothing is refunded from here; Todd sends the money on the
// marketplace. Until migration 0083 has run, hints are empty and the page
// says so. The arithmetic is in refunds-core.ts.

import { db } from "@/db";
import { sql } from "drizzle-orm";
import { addressLines } from "@/lib/labels/address";
import { decodeEntities } from "@/lib/ebay/entities";
import { buyerKey, calcRefund, cleanDay, parseCost, refundHints, splitRefund, type RefundHint, type RefundOrder, type SavedRefund } from "./refunds-core";

type Row = Record<string, unknown>;
const rows = async (q: ReturnType<typeof sql>): Promise<Row[]> => ((await db.execute(q)) as { rows?: Row[] }).rows ?? [];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const cleanIds = (ids: string[]) => Array.from(new Set(ids.filter((id) => UUID.test(id)).map((id) => id.toLowerCase()))).slice(0, 500);
const idArray = (ids: string[]) => sql`${`{${ids.join(",")}}`}::uuid[]`;
const text = (v: unknown) => (v == null || v === "" ? null : String(v));
const num = (v: unknown) => (v == null ? null : Number(v));

const WEBSITE = new Set(["tes", "fia", "rnr"]);
export const buyerLabel = (venue: string, username: string | null, name: string | null) => (username && !WEBSITE.has(venue) ? `@${username}` : name);

export async function refundsReady(): Promise<boolean> {
  const [r] = await rows(sql`SELECT to_regclass('public.ship_refunds') IS NOT NULL AS ok`);
  return !!r?.ok;
}

/** These orders and the same buyers' other recent ones: still open, or shipped in the last 30 days. */
export async function buyerOrders(ids: string[]): Promise<RefundOrder[]> {
  const clean = cleanIds(ids);
  if (!clean.length) return [];
  const list = await rows(sql`
    WITH who AS (
      SELECT DISTINCT venue, lower(btrim(COALESCE(NULLIF(buyer_username, ''), buyer_name))) AS k
      FROM ship_orders WHERE id = ANY(${idArray(clean)})
    )
    SELECT o.id, o.venue, o.venue_order_id, o.buyer_username, o.buyer_name, o.ship_to, o.status,
           to_char(o.sold_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS sold, to_char(o.shipped_at, 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS shipped,
           CASE WHEN o.shipping_paid IS NULL AND m.paid IS NULL THEN NULL ELSE COALESCE(o.shipping_paid, 0) + COALESCE(m.paid, 0) END AS paid,
           COALESCE(m.n, 0) AS combined, t.titles
    FROM ship_orders o
    -- Orders folded in with "Combine selected" keep the shipping they paid.
    LEFT JOIN LATERAL (SELECT sum(x.shipping_paid) AS paid, count(*)::int AS n FROM ship_orders x WHERE x.merged_into = o.id AND x.shipping_paid IS NOT NULL) m ON true
    LEFT JOIN LATERAL (SELECT array_to_json(array_agg(COALESCE(l.title, '(no title)') ORDER BY l.created_at)) AS titles FROM ship_order_lines l WHERE l.order_id = o.id) t ON true
    WHERE (o.id = ANY(${idArray(clean)})
       OR EXISTS (SELECT 1 FROM who w WHERE w.venue = o.venue AND w.k = lower(btrim(COALESCE(NULLIF(o.buyer_username, ''), o.buyer_name)))))
      AND (o.status IN ('to_pick', 'packed') OR (o.status = 'shipped' AND (o.shipped_at > now() - interval '30 days' OR o.id = ANY(${idArray(clean)}))))
    ORDER BY o.sold_at, o.created_at`);
  return list.map((r) => {
    const titles = (Array.isArray(r.titles) ? r.titles : []).map((t) => decodeEntities(String(t)));
    const name = r.buyer_name ? decodeEntities(String(r.buyer_name)) : null;
    return {
      id: String(r.id),
      venue: String(r.venue),
      ref: text(r.venue_order_id),
      buyerUsername: text(r.buyer_username),
      buyerName: name,
      status: String(r.status),
      soldAt: text(r.sold),
      shippedAt: text(r.shipped),
      shippingPaid: num(r.paid),
      combined: Number(r.combined ?? 0),
      title: titles.length > 1 ? `${titles[0]} + ${titles.length - 1} more` : titles[0] ?? "(no title)",
      address: r.ship_to ? addressLines(name, r.ship_to).join(", ") || null : null,
    };
  });
}

const SAVED = sql`SELECT r.*, to_char(r.refunded_on, 'YYYY-MM-DD') AS day, array_to_json(r.order_ids) AS ids FROM ship_refunds r`;
function toSaved(r: Row): SavedRefund {
  return {
    id: String(r.id),
    venue: String(r.venue),
    buyer: buyerLabel(String(r.venue), text(r.buyer_username), text(r.buyer_name)),
    orderIds: (r.ids as unknown[]).map(String),
    orders: (Array.isArray(r.orders) ? r.orders : []) as SavedRefund["orders"],
    paid: Number(r.shipping_paid),
    cost: Number(r.shipping_cost),
    refund: Number(r.refund),
    date: String(r.day),
  };
}

export async function refundsFor(ids: string[]): Promise<SavedRefund[]> {
  const clean = cleanIds(ids);
  if (!clean.length) return [];
  return (await rows(sql`${SAVED} WHERE r.voided_at IS NULL AND r.order_ids && ${idArray(clean)} ORDER BY r.created_at DESC`)).map(toSaved);
}

export async function recentRefunds(limit = 200): Promise<SavedRefund[]> {
  return (await rows(sql`${SAVED} WHERE r.voided_at IS NULL ORDER BY r.refunded_on DESC, r.created_at DESC LIMIT ${limit}`)).map(toSaved);
}

/** For the books: how much shipping was given back on each of these orders. */
export async function refundShares(ids: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (!ids.length || !(await refundsReady())) return out;
  for (const r of await rows(sql`${SAVED} WHERE r.voided_at IS NULL AND r.order_ids && ${idArray(ids.filter((id) => UUID.test(id)))}`)) {
    const s = toSaved(r);
    splitRefund(s.orders, s.refund).forEach((share, id) => out.set(id, share));
  }
  return out;
}

/** Per package on screen: does it ship with others from the same buyer, or already have a refund on file? */
export async function loadRefundHints(ids: string[]): Promise<Record<string, RefundHint>> {
  if (!ids.length || !(await refundsReady())) return {};
  const all = await buyerOrders(ids);
  return refundHints(ids, all, await refundsFor(all.map((o) => o.id)));
}

/** Keep (or change) a refund. What the buyer paid is read again here, not taken from the screen. */
export async function saveRefund(input: { id?: unknown; ids?: unknown; cost?: unknown; date?: unknown }, who: string): Promise<SavedRefund> {
  const ids = cleanIds(Array.isArray(input.ids) ? input.ids.map(String) : []);
  if (!ids.length) throw new Error("Tick at least one order.");
  const cost = parseCost(input.cost);
  if (cost == null) throw new Error("Enter what the shipping cost you, like 12.40.");
  const date = cleanDay(input.date);
  if (!date) throw new Error("Pick the refund date.");
  const id = input.id ? String(input.id) : null;
  if (id && !UUID.test(id)) throw new Error("Bad refund id.");

  const orders = (await buyerOrders(ids)).filter((o) => ids.includes(o.id));
  if (orders.length !== ids.length) throw new Error("Some of those orders are cancelled or combined now. Reload the page.");
  if (new Set(orders.map(buyerKey)).size !== 1 || (orders.length > 1 && !buyerKey(orders[0]))) throw new Error("Those orders aren't all from one buyer.");
  const { paid, refund } = calcRefund(orders.map((o) => o.shippingPaid), cost);
  if (!refund) throw new Error("There's nothing to refund: the shipping cost at least what the buyer paid.");
  const first = orders[0];
  const snapshot = JSON.stringify(orders.map((o) => ({ id: o.id, ref: o.ref, title: o.title, paid: o.shippingPaid })));

  // An order can only be in one refund, so the same shipping isn't given back twice.
  const free = sql`NOT EXISTS (SELECT 1 FROM ship_refunds x WHERE x.voided_at IS NULL AND x.order_ids && ${idArray(ids)} AND x.id IS DISTINCT FROM ${id}::uuid)`;
  const [r] = id
    ? await rows(sql`
        UPDATE ship_refunds SET order_ids = ${idArray(ids)}, orders = ${snapshot}::jsonb, shipping_paid = ${paid}::numeric,
          shipping_cost = ${cost}::numeric, refund = ${refund}::numeric, refunded_on = ${date}::date, updated_at = now()
        WHERE id = ${id}::uuid AND voided_at IS NULL AND ${free} RETURNING id`)
    : await rows(sql`
        INSERT INTO ship_refunds (venue, buyer_username, buyer_name, order_ids, orders, shipping_paid, shipping_cost, refund, refunded_on, created_by)
        SELECT ${first.venue}, ${first.buyerUsername}::text, ${first.buyerName}::text, ${idArray(ids)}, ${snapshot}::jsonb,
               ${paid}::numeric, ${cost}::numeric, ${refund}::numeric, ${date}::date, ${who}
        WHERE ${free} RETURNING id`);
  if (!r) throw new Error("One of those orders already has a shipping refund on file. Reload the page to see it.");
  const [saved] = await rows(sql`${SAVED} WHERE r.id = ${String(r.id)}::uuid`);
  return toSaved(saved);
}

/** Take a refund off the books; the row stays, marked. */
export async function voidRefund(id: string): Promise<number> {
  if (!UUID.test(id)) throw new Error("Bad refund id.");
  return (await rows(sql`UPDATE ship_refunds SET voided_at = now(), updated_at = now() WHERE id = ${id}::uuid AND voided_at IS NULL RETURNING id`)).length;
}
