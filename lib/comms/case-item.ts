// Which bin an inbox conversation's item is in, so Todd can pull it without
// looking it up in Nifty. Reads the item registry only.
//
// Tried in order, stopping at the first that finds a bin:
//   1. the marketplace's own listing id on the case (eBay, Poshmark) or on
//      its offer (Mercari);
//   2. the eBay listing's SKU;
//   3. the case's title against the registry's: the same title, else a
//      shortened one, else (Depop, which shows a description) the longest
//      registry title the text begins with.

import { sql } from "drizzle-orm";
import { db } from "@/db";
import { SQL_TITLE_KEY, bestTitleHits, settle, titleKey, type CaseItem, type ItemHit, type TitleHit } from "./case-item-core";

type R = Record<string, unknown>;
const rows = async (q: ReturnType<typeof sql>) => ((await db.execute(q)) as unknown as { rows?: R[] }).rows ?? [];
const hit = (r: R): ItemHit => ({ bin: r.bin_sku == null ? null : String(r.bin_sku), title: r.title == null ? null : String(r.title) });

/** Buyer conversations and offers on a marketplace are about an item on a shelf; eBay's notices, shop mail and people selling to Todd aren't. */
export const hasShelfItem = (c: { venue: string; kind: string }) => ["message", "comment", "offer"].includes(c.kind) && c.venue !== "fia" && c.venue !== "tes";

export async function itemForCase(c: { id: string; venue: string; kind: string; refType: string | null; refId: string | null; title: string | null }): Promise<CaseItem | null> {
  try {
    // 1. The listing itself.
    let listingId = c.refType === "listing" ? c.refId : null;
    if (!listingId && c.kind === "offer") {
      listingId = ((await rows(sql`SELECT item_ref FROM comms_offers WHERE case_id = ${c.id}::uuid AND item_ref IS NOT NULL LIMIT 1`).catch(() => []))[0]?.item_ref as string | undefined) ?? null;
    }
    if (listingId) {
      const byListing = settle(
        (
          await rows(sql`
            SELECT r.bin_sku, r.title FROM venue_listings v JOIN registry_items r ON r.id = v.registry_item_id
            WHERE v.venue = ${c.venue} AND v.venue_listing_id = ${listingId}
            UNION ALL
            SELECT r.bin_sku, r.title FROM registry_items r WHERE ${c.venue} = 'ebay' AND r.primary_ebay_item_id = ${listingId}
            LIMIT 6`)
        ).map(hit),
        "listing"
      );
      if (byListing) return byListing;
      // 2. eBay's own SKU field holds the bin on Todd's listings.
      if (c.venue === "ebay") {
        const [e] = await rows(sql`SELECT sku AS bin_sku, title FROM ebay_listings WHERE item_id = ${listingId} LIMIT 1`);
        const bySku = e ? settle([hit(e)], "listing") : null;
        if (bySku) return bySku;
      }
    }
    // 3. The title. One pass over the registry, comparing letters and digits only.
    // Marketplace notices ("X made you an offer") match nothing and fall through.
    const key = titleKey(c.title);
    if (!key) return null;
    const rn = sql.raw(SQL_TITLE_KEY);
    const found = await rows(sql`
      WITH r AS (SELECT bin_sku, title, ${rn} AS rn FROM registry_items WHERE bin_sku IS NOT NULL AND title IS NOT NULL)
      SELECT bin_sku, title, length(rn) AS len,
             CASE WHEN rn = ${key} THEN 1 WHEN left(rn, ${key.length}) = ${key} THEN 2 ELSE 3 END AS rank
      FROM r
      WHERE rn = ${key}
         OR (${key.length} >= 18 AND left(rn, ${key.length}) = ${key})
         OR (length(rn) >= 18 AND length(rn) < ${key.length} AND left(${key}, length(rn)) = rn)
      ORDER BY 4, 3 DESC
      LIMIT 20`);
    const best = bestTitleHits(found.map((r): TitleHit => ({ ...hit(r), rank: Number(r.rank) as 1 | 2 | 3, len: Number(r.len) })));
    return best ? settle(best.hits, best.how) : null;
  } catch {
    return null; // the registry is a help, never a reason for the page to fail
  }
}

/**
 * The Mercari item a conversation is about, when it has sold: from its
 * offer, its listing reference, or the registry item the bin lookup settled
 * on. Mercari's order page is addressed by this id. Null when it can't be
 * told, or the item isn't in the ship queue as a Mercari sale.
 */
export async function soldMercariItem(c: { id: string; venue: string; refType: string | null; refId: string | null }, registryTitle: string | null): Promise<string | null> {
  if (c.venue !== "mercari") return null;
  try {
    let id = c.refType === "listing" && /^m\d+$/.test(c.refId ?? "") ? c.refId : null;
    id ??= ((await rows(sql`SELECT item_ref FROM comms_offers WHERE case_id = ${c.id}::uuid AND item_ref IS NOT NULL ORDER BY created_at DESC LIMIT 1`).catch(() => []))[0]?.item_ref as string | undefined) ?? null;
    if (!id && registryTitle) {
      const found = await rows(sql`SELECT DISTINCT v.venue_listing_id FROM venue_listings v JOIN registry_items r ON r.id = v.registry_item_id WHERE v.venue = 'mercari' AND r.title = ${registryTitle} AND v.venue_listing_id IS NOT NULL LIMIT 2`);
      if (found.length === 1) id = String(found[0].venue_listing_id);
    }
    if (!id) return null;
    const [sold] = await rows(sql`SELECT 1 AS ok FROM ship_orders WHERE venue = 'mercari' AND venue_order_id = ${id} AND status <> 'merged' LIMIT 1`);
    return sold ? id : null;
  } catch {
    return null;
  }
}

