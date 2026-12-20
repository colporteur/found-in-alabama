// The second invoice label for eBay orders (Dec 19, 2026). Page one is
// crowded, so eBay packages can carry a second 4 × 6 label that:
//   - asks the buyer to save Alabama Collects as a seller on eBay (which
//     also signs them up for the store newsletter),
//   - names a few items from the shelf page one already recommends,
//   - gives the "We buy" line room to be read.
//
// Todd's choices: text only to start (photos are a tick box, to compare on
// a test print); the items are "on eBay or" his own site; the QR code goes
// to his own site, which links to every marketplace he sells on.
//
// Items are Just in first (first listed in the last 30 days and not a Nifty
// recreate, the newsletter rule), then by price. Nothing here is ever
// described as new on the label, so older stock may fill the list.

import { db } from "@/db";
import { sql } from "drizzle-orm";
import { getNewArrivals } from "@/lib/ebay/storefront";
import { JUST_IN_DAYS } from "@/lib/ebay/newsletter-core";
import type { SiteKey } from "@/lib/sites";

import { choosePicks, withDescendants, type Page2Item } from "./invoice-page2-core";

export * from "./invoice-page2-core";

const cache = new Map<string, Promise<Page2Item[]>>();

/** In-stock listings on a shelf (a category and all under it), Just in first, then by price. */
async function shelfCandidates(categoryIds: string[]): Promise<Page2Item[]> {
  if (!categoryIds.length) return [];
  const ids = sql.join(categoryIds.map((c) => sql`${c}`), sql`, `);
  const res = (await db.execute(sql`
    SELECT l.title, l.price::text AS price, l.primary_image_url AS img,
      (l.start_time > ((date_trunc('day', now() AT TIME ZONE 'America/Chicago') - make_interval(days => ${JUST_IN_DAYS})) AT TIME ZONE 'America/Chicago')
        AND NOT EXISTS (
          SELECT 1 FROM registry_items r JOIN registry_items x ON x.title_normalized = r.title_normalized
          WHERE r.primary_ebay_item_id = l.item_id
            AND x.primary_ebay_item_id IS NOT NULL AND x.primary_ebay_item_id <> l.item_id
            AND x.created_at < l.start_time - interval '3 days'
        )) AS just_in
    FROM ebay_listings l
    WHERE l.quantity > 0 AND (l.store_category_1_id IN (${ids}) OR l.store_category_2_id IN (${ids}))
    ORDER BY just_in DESC, l.price DESC NULLS LAST
    LIMIT 24
  `)) as unknown as { rows?: Record<string, unknown>[] };
  return (res.rows ?? []).map((r) => ({
    title: String(r.title ?? ""),
    price: r.price == null ? null : String(r.price),
    img: r.img == null ? null : String(r.img),
  }));
}

/**
 * A few items to name on an eBay package's second label: from the shelf the
 * invoice recommends, or the store's newest first-time listings when the
 * recommendation is the whole store.
 */
export async function page2Picks(opts: {
  site: SiteKey;
  categoryId: string | null;
  cats: { categoryId: string; parentCategoryId: string | null }[];
  boughtTitles: string[];
  limit?: number;
}): Promise<Page2Item[]> {
  const key = `${opts.site}|${opts.categoryId ?? ""}`;
  if (!cache.has(key)) {
    cache.set(
      key,
      (opts.categoryId
        ? shelfCandidates(withDescendants(opts.cats, opts.categoryId))
        : getNewArrivals(24, { site: opts.site }).then((items) => items.map((i) => ({ title: i.title, price: i.price, img: i.imageUrl })))
      ).catch((err) => {
        console.error("[invoice page 2] picks failed", err);
        return [];
      })
    );
    // Counts and prices move; don't keep a list past this request for long.
    setTimeout(() => cache.delete(key), 60_000).unref?.();
  }
  return choosePicks(await cache.get(key)!, opts.boughtTitles, opts.limit ?? 4);
}
