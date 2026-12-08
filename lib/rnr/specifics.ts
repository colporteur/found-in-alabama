// eBay item specifics for Revelry & Reverence listings: what is still to
// fetch, fetching a batch, and reading one listing's for its product page.
// The mirror (ebay_listings) does not get specifics from the regular
// syncs; this is one GetItem call per listing, run from /admin/rnr.

import { sql } from "drizzle-orm";
import { db } from "@/db";
import { fetchItemForSpecifics } from "@/lib/ebay/calls";
import { isQuotaError } from "@/lib/ebay/quota";
import { listRnrItemIds } from "@/lib/rnr/storefront";
import { detailRows, toSpecificsMap, type DetailRow } from "./specifics-core";

type Rows<T> = { rows?: T[] };

/** In-stock R&R listings that have not been looked up yet. */
export async function specificsQueue(): Promise<{ todo: string[]; total: number }> {
  const [ids, res] = await Promise.all([
    listRnrItemIds(),
    db.execute(sql`SELECT item_id AS id FROM ebay_listings WHERE quantity > 0 AND item_specifics_at IS NULL ORDER BY start_time DESC NULLS LAST`),
  ]);
  const inStore = new Set(ids);
  const missing = ((res as unknown as Rows<{ id: string }>).rows ?? []).map((r) => String(r.id)).filter((id) => inStore.has(id));
  return { todo: missing, total: inStore.size };
}

export type SpecificsBatch = {
  fetched: number;
  withDetails: number;
  failed: number;
  remaining: number;
  total: number;
  /** Set when eBay's daily call limit stopped the batch. */
  quota: boolean;
  error: string | null;
};

/** Look up to `limit` listings up on eBay and save what comes back. */
export async function fetchSpecificsBatch(limit: number): Promise<SpecificsBatch> {
  const { todo, total } = await specificsQueue();
  const out: SpecificsBatch = { fetched: 0, withDetails: 0, failed: 0, remaining: todo.length, total, quota: false, error: null };
  for (const itemId of todo.slice(0, Math.max(1, Math.min(25, limit)))) {
    try {
      const item = await fetchItemForSpecifics(itemId);
      const map = item ? toSpecificsMap(item.specifics) : {};
      await db.execute(sql`
        UPDATE ebay_listings SET item_specifics = ${JSON.stringify(map)}::jsonb, item_specifics_at = now()
        WHERE item_id = ${itemId}`);
      out.fetched++;
      if (detailRows(map).length) out.withDetails++;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (isQuotaError(msg)) {
        out.quota = true;
        out.error = msg.slice(0, 200);
        break;
      }
      // Stamp it anyway so one bad listing cannot hold the queue up.
      await db.execute(sql`UPDATE ebay_listings SET item_specifics_at = now() WHERE item_id = ${itemId}`).catch(() => {});
      out.failed++;
      out.error = `${itemId}: ${msg.slice(0, 160)}`;
    }
    out.remaining--;
  }
  return out;
}

/** The detail rows for one listing's product page (empty if none saved). */
export async function itemDetailRows(itemId: string): Promise<DetailRow[]> {
  if (!/^\d{6,20}$/.test(itemId)) return [];
  try {
    const res = await db.execute(sql`SELECT item_specifics AS s FROM ebay_listings WHERE item_id = ${itemId} LIMIT 1`);
    return detailRows(((res as unknown as Rows<{ s: unknown }>).rows ?? [])[0]?.s);
  } catch (err) {
    // Before migration 0073 has run the column does not exist; show nothing.
    console.error("[rnr specifics] read failed", err);
    return [];
  }
}
