// How a package's label was bought, and the tracking eBay holds for it
// (Phase COMMS-6a).
//
//   * The Label Combiner extension tells FIA when an eBay order is handed to
//     Pirate Ship, and again with the tracking number once the label exists.
//     That is the only way to know a label came from Pirate Ship: eBay's
//     records look the same either way.
//   * For every shipped eBay order with no tracking on file, eBay is asked
//     (read-only) for its shipments. Nothing was storing that before, so the
//     inbox had no tracking for eBay orders.
//
// Kept in its own table (ship_label_notes) so nothing else changes shape.

import { sql } from "drizzle-orm";
import { db } from "@/db";
import { fetchEbayShipments, pickShipment } from "@/lib/ebay/orders";

export const LABEL_VIAS = ["pirate_ship"] as const;
export type LabelVia = (typeof LABEL_VIAS)[number];

const ORDER_REF = /^[0-9][0-9-]{6,30}$/;
const TRACKING = /^[0-9A-Za-z]{8,40}$/;
const MAX_CHECKS = 8;
const PER_RUN = 20;

type R = Record<string, unknown>;
const rows = async (q: ReturnType<typeof sql>) => ((await db.execute(q)) as unknown as { rows?: R[] }).rows ?? [];

export type NoteResult = { ok: true; matched: boolean; trackingSaved: boolean } | { ok: false; error: string };

/** Record that an eBay order's label was bought through `via`, with its tracking when known. */
export async function noteLabel(input: { venue: unknown; order: unknown; via: unknown; tracking?: unknown }): Promise<NoteResult> {
  if (input.venue !== "ebay") return { ok: false, error: "Only eBay orders are noted here." };
  const order = String(input.order ?? "").trim();
  if (!ORDER_REF.test(order)) return { ok: false, error: "That isn't an eBay order number." };
  if (!(LABEL_VIAS as readonly string[]).includes(String(input.via))) return { ok: false, error: "Unknown label source." };
  const tracking = input.tracking == null ? null : String(input.tracking).replace(/\s+/g, "");
  if (tracking != null && !TRACKING.test(tracking)) return { ok: false, error: "That doesn't look like a tracking number." };

  await db.execute(sql`
    INSERT INTO ship_label_notes (venue, order_ref, label_via, label_via_at)
    VALUES ('ebay', ${order}, ${String(input.via)}, now())
    ON CONFLICT (venue, order_ref) DO UPDATE SET label_via = EXCLUDED.label_via, label_via_at = COALESCE(ship_label_notes.label_via_at, now()), updated_at = now()`);
  const hit = await rows(sql`SELECT id FROM ship_orders WHERE venue = 'ebay' AND (venue_order_id = ${order} OR order_key = ${`ebay:${order}`}) AND status <> 'merged' LIMIT 1`);
  let trackingSaved = false;
  if (hit[0] && tracking) {
    // Never over a number already on file (eBay's own record wins once it arrives).
    const up = await rows(sql`
      UPDATE ship_orders SET tracking_number = ${tracking}, carrier = COALESCE(carrier, 'USPS'), updated_at = now(), updated_by = 'label combiner'
      WHERE id = ${String(hit[0].id)}::uuid AND tracking_number IS NULL RETURNING id`);
    trackingSaved = up.length > 0;
  }
  return { ok: true, matched: hit.length > 0, trackingSaved };
}

/** Label source by eBay order number, for the orders given. Empty before the migration. */
export async function labelVias(orderRefs: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const refs = orderRefs.filter((r) => ORDER_REF.test(r));
  if (!refs.length) return out;
  try {
    for (const r of await rows(sql`SELECT order_ref, label_via FROM ship_label_notes WHERE venue = 'ebay' AND label_via IS NOT NULL AND order_ref IN (${sql.join(refs.map((x) => sql`${x}`), sql`, `)})`)) {
      out.set(String(r.order_ref), String(r.label_via));
    }
  } catch {
    /* table not migrated yet */
  }
  return out;
}

export type TrackingSync = { checked: number; found: number; errors: string[]; ready: boolean };

/**
 * Shipped eBay orders with no tracking on file: ask eBay for their shipments
 * and store the tracking number, carrier and real ship date. An order with
 * none (stamped mail) is asked again every six hours, eight times at most.
 */
export async function syncEbayTracking(fetchShipments: typeof fetchEbayShipments = fetchEbayShipments): Promise<TrackingSync> {
  const out: TrackingSync = { checked: 0, found: 0, errors: [], ready: true };
  let due: R[];
  try {
    due = await rows(sql`
      SELECT o.id, o.venue_order_id
      FROM ship_orders o
      LEFT JOIN ship_label_notes n ON n.venue = 'ebay' AND n.order_ref = o.venue_order_id
      WHERE o.venue = 'ebay' AND o.status = 'shipped' AND o.tracking_number IS NULL AND o.venue_order_id IS NOT NULL
        AND o.shipped_at > now() - interval '60 days'
        AND COALESCE(n.tracking_checks, 0) < ${MAX_CHECKS}
        AND (n.tracking_checked_at IS NULL OR n.tracking_checked_at < now() - interval '6 hours')
      ORDER BY n.tracking_checked_at NULLS FIRST, o.shipped_at DESC
      LIMIT ${PER_RUN}`);
  } catch {
    out.ready = false; // migration 0063 not run yet
    return out;
  }
  for (const o of due) {
    const ref = String(o.venue_order_id);
    try {
      const shipments = await fetchShipments(ref);
      if (shipments === null) break; // no order access granted
      out.checked++;
      await db.execute(sql`
        INSERT INTO ship_label_notes (venue, order_ref, tracking_checked_at, tracking_checks) VALUES ('ebay', ${ref}, now(), 1)
        ON CONFLICT (venue, order_ref) DO UPDATE SET tracking_checked_at = now(), tracking_checks = ship_label_notes.tracking_checks + 1, updated_at = now()`);
      const s = pickShipment(shipments);
      if (!s) continue;
      const shippedAt = s.shippedAt && !Number.isNaN(new Date(s.shippedAt).getTime()) ? new Date(s.shippedAt).toISOString() : null;
      if (s.trackingNumber && TRACKING.test(s.trackingNumber)) {
        out.found++;
        await db.execute(sql`
          UPDATE ship_orders SET tracking_number = ${s.trackingNumber}, carrier = COALESCE(${s.carrier}, carrier),
                 shipped_at = COALESCE(${shippedAt}::timestamptz, shipped_at), updated_at = now(), updated_by = 'ebay'
          WHERE id = ${String(o.id)}::uuid AND tracking_number IS NULL`);
      } else if (shippedAt) {
        // No tracking (stamped mail), but eBay knows the day it was marked shipped.
        await db.execute(sql`UPDATE ship_orders SET shipped_at = ${shippedAt}::timestamptz WHERE id = ${String(o.id)}::uuid`);
      }
    } catch (err) {
      out.errors.push(`tracking ${ref}: ${err instanceof Error ? err.message.slice(0, 160) : "error"}`);
      if (out.errors.length >= 3) break;
    }
  }
  return out;
}
