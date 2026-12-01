// Shipping-protection claims Todd is tracking (Phase COMMS-6b). One per
// package. The portal works out the route and the dates (claims-core.ts) and
// keeps the status; filing happens on eBay's or USPS's own form.
// Raw SQL against its own table, so nothing else changes shape and every
// reader is quiet until migration 0064 has run.

import { sql } from "drizzle-orm";
import { db } from "@/db";
import { labelVias } from "@/lib/fulfillment/labels";
import { CLAIM_STATUSES, planClaim, type ClaimFacts, type ClaimPlan, type ClaimReason, type ClaimStatus } from "./claims-core";

type R = Record<string, unknown>;
const rows = async (q: ReturnType<typeof sql>) => ((await db.execute(q)) as unknown as { rows?: R[] }).rows ?? [];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const iso = (v: unknown) => (v == null ? null : v instanceof Date ? v.toISOString() : new Date(String(v).replace(" ", "T") + (/[zZ]|[+-]\d\d/.test(String(v)) ? "" : "Z")).toISOString());
const num = (v: unknown) => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));

export type ClaimOrder = {
  orderId: string;
  venue: string;
  venueOrderId: string | null;
  buyerName: string | null;
  buyerUsername: string | null;
  soldAt: string | null;
  shippedAt: string | null;
  trackingNumber: string | null;
  carrier: string | null;
  labelVia: string | null;
  itemTotal: number | null;
  lines: { title: string | null; ebayItemId: string | null; price: number | null }[];
};

async function loadOrder(orderId: string): Promise<ClaimOrder | null> {
  const [r] = await rows(sql`
    SELECT o.id, o.venue, o.venue_order_id, o.buyer_name, o.buyer_username, o.sold_at, o.shipped_at, o.tracking_number, o.carrier,
           COALESCE((SELECT json_agg(json_build_object('title', l.title, 'ebayItemId', l.ebay_item_id, 'price', l.price, 'quantity', l.quantity))
                     FROM ship_order_lines l WHERE l.order_id = o.id), '[]'::json) AS lines
    FROM ship_orders o WHERE o.id = ${orderId}::uuid LIMIT 1`);
  if (!r) return null;
  const lines = (Array.isArray(r.lines) ? r.lines : []) as R[];
  const priced = lines.map((l) => (num(l.price) ?? NaN) * (num(l.quantity) ?? 1));
  const ref = (r.venue_order_id as string | null) ?? null;
  const via = r.venue === "ebay" && ref ? (await labelVias([ref])).get(ref) ?? null : r.venue === "tes" || r.venue === "fia" ? "pirate_ship" : null;
  return {
    orderId: String(r.id),
    venue: String(r.venue),
    venueOrderId: ref,
    buyerName: (r.buyer_name as string | null) ?? null,
    buyerUsername: (r.buyer_username as string | null) ?? null,
    soldAt: iso(r.sold_at),
    shippedAt: iso(r.shipped_at),
    trackingNumber: (r.tracking_number as string | null) ?? null,
    carrier: (r.carrier as string | null) ?? null,
    labelVia: via,
    itemTotal: priced.length && priced.every((p) => Number.isFinite(p)) ? Math.round(priced.reduce((a, b) => a + b, 0) * 100) / 100 : null,
    lines: lines.map((l) => ({ title: (l.title as string | null) ?? null, ebayItemId: (l.ebayItemId as string | null) ?? null, price: num(l.price) })),
  };
}

const facts = (o: ClaimOrder): ClaimFacts => ({ venue: o.venue, shippedAt: o.shippedAt ? new Date(o.shippedAt) : null, trackingNumber: o.trackingNumber, carrier: o.carrier, labelVia: o.labelVia, itemTotal: o.itemTotal, itemCount: Math.max(1, o.lines.length) });

/** What a claim on this package would look like, without recording anything. */
export async function previewClaim(orderId: string, reason: ClaimReason): Promise<{ order: ClaimOrder; plan: ClaimPlan } | null> {
  if (!UUID.test(orderId)) return null;
  const order = await loadOrder(orderId);
  return order ? { order, plan: planClaim(facts(order), reason) } : null;
}

export type OpenResult = { ok: true; id: string } | { ok: false; error: string };

/** Start tracking a claim on a package. One per package; a second ask returns the first. */
export async function openClaim(orderId: string, caseId: string | null, reason: ClaimReason, who: string): Promise<OpenResult> {
  const pv = await previewClaim(orderId, reason);
  if (!pv) return { ok: false, error: "Order not found." };
  if (pv.plan.route === "none") return { ok: false, error: pv.plan.notes[0] ?? "No shipping protection found for this package." };
  const [row] = await rows(sql`
    INSERT INTO comms_claims (ship_order_id, case_id, route, reason, amount, earliest_at, latest_at, created_by)
    VALUES (${orderId}::uuid, ${caseId && UUID.test(caseId) ? caseId : null}::uuid, ${pv.plan.route}, ${reason}, ${pv.plan.amount}::numeric,
            ${pv.plan.earliest?.toISOString() ?? null}::timestamptz, ${pv.plan.latest?.toISOString() ?? null}::timestamptz, ${who})
    ON CONFLICT (ship_order_id) DO UPDATE SET updated_at = now()
    RETURNING id`);
  return row ? { ok: true, id: String(row.id) } : { ok: false, error: "Couldn't start the claim." };
}

export type ClaimPatch = { status?: unknown; claimRef?: unknown; paidAmount?: unknown; note?: unknown; amount?: unknown };

export async function updateClaim(id: string, patch: ClaimPatch, who: string): Promise<boolean> {
  if (!UUID.test(id)) return false;
  const status = (CLAIM_STATUSES as readonly string[]).includes(String(patch.status)) ? (String(patch.status) as ClaimStatus) : null;
  const ref = patch.claimRef === undefined ? undefined : String(patch.claimRef ?? "").trim().slice(0, 80) || null;
  const note = patch.note === undefined ? undefined : String(patch.note ?? "").trim().slice(0, 1000) || null;
  const paid = patch.paidAmount === undefined ? undefined : num(patch.paidAmount);
  const amount = patch.amount === undefined ? undefined : num(patch.amount);
  const out = await rows(sql`
    UPDATE comms_claims SET
      status = COALESCE(${status}, status),
      filed_at = CASE WHEN ${status} = 'filed' AND filed_at IS NULL THEN now() WHEN ${status} = 'waiting' THEN NULL ELSE filed_at END,
      claim_ref = CASE WHEN ${ref !== undefined} THEN ${ref ?? null} ELSE claim_ref END,
      note = CASE WHEN ${note !== undefined} THEN ${note ?? null} ELSE note END,
      paid_amount = CASE WHEN ${paid !== undefined} THEN ${paid ?? null}::numeric ELSE paid_amount END,
      amount = CASE WHEN ${amount !== undefined} THEN ${amount ?? null}::numeric ELSE amount END,
      updated_at = now(), created_by = COALESCE(created_by, ${who})
    WHERE id = ${id}::uuid RETURNING id`);
  return out.length > 0;
}

export type ClaimRow = { id: string; orderId: string; caseId: string | null; route: string; reason: ClaimReason; status: ClaimStatus; amount: number | null; earliest: string | null; latest: string | null; filedAt: string | null; claimRef: string | null; paidAmount: number | null; note: string | null; createdAt: string | null };

const toClaim = (r: R): ClaimRow => ({ id: String(r.id), orderId: String(r.ship_order_id), caseId: (r.case_id as string | null) ?? null, route: String(r.route), reason: r.reason === "damaged" ? "damaged" : "lost", status: String(r.status) as ClaimStatus, amount: num(r.amount), earliest: iso(r.earliest_at), latest: iso(r.latest_at), filedAt: iso(r.filed_at), claimRef: (r.claim_ref as string | null) ?? null, paidAmount: num(r.paid_amount), note: (r.note as string | null) ?? null, createdAt: iso(r.created_at) });

export type ClaimView = ClaimRow & { order: ClaimOrder | null; plan: ClaimPlan | null };

/** Open claims first (soonest deadline on top), then the settled ones. */
export async function listClaims(): Promise<ClaimView[]> {
  let list: R[];
  try {
    list = await rows(sql`SELECT * FROM comms_claims ORDER BY (status IN ('waiting', 'filed')) DESC, (status = 'waiting') DESC, latest_at ASC NULLS LAST, updated_at DESC LIMIT 100`);
  } catch {
    return []; // not migrated yet
  }
  const out: ClaimView[] = [];
  for (const r of list) {
    const c = toClaim(r);
    const order = await loadOrder(c.orderId).catch(() => null);
    out.push({ ...c, order, plan: order ? planClaim(facts(order), c.reason) : null });
  }
  return out;
}

/** Claims by package, for the order cards on a case page. */
export async function claimsForOrders(orderIds: string[]): Promise<Map<string, ClaimRow>> {
  const out = new Map<string, ClaimRow>();
  const ids = orderIds.filter((i) => UUID.test(i));
  if (!ids.length) return out;
  try {
    for (const r of await rows(sql`SELECT * FROM comms_claims WHERE ship_order_id IN (${sql.join(ids.map((i) => sql`${i}::uuid`), sql`, `)})`)) out.set(String(r.ship_order_id), toClaim(r));
  } catch {
    /* not migrated yet */
  }
  return out;
}

export type ClaimCounts = { fileNow: number; closing: number; ready: boolean };

/** For the inbox banner: claims that can be filed today, and those within 10 days of their deadline. */
export async function claimCounts(): Promise<ClaimCounts> {
  try {
    const [r] = await rows(sql`
      SELECT count(*) FILTER (WHERE status = 'waiting' AND (earliest_at IS NULL OR earliest_at <= now()) AND (latest_at IS NULL OR latest_at >= now()))::int AS file_now,
             count(*) FILTER (WHERE status = 'waiting' AND latest_at >= now() AND latest_at < now() + interval '10 days' AND (earliest_at IS NULL OR earliest_at <= now()))::int AS closing
      FROM comms_claims`);
    return { fileNow: Number(r?.file_now ?? 0), closing: Number(r?.closing ?? 0), ready: true };
  } catch {
    return { fileNow: 0, closing: 0, ready: false };
  }
}
