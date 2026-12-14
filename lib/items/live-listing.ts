// Which in-stock eBay listing a Nifty-captured item (the `items` table)
// is today — so journal haul cards and the old /products/[slug] pages can
// open the full product page (/item/[itemId]: every photo, the whole
// description, Add to cart) instead of the one-photo capture page.
//
// Two steps:
//  1. The eBay item id in the item's own marketplaceUrls.ebay, when that
//     listing is still in stock.
//  2. Otherwise an exact title match. A relist gets a new eBay item id and
//     the capture row keeps the old one, so the id alone misses a lot of
//     stock that is still for sale. Only a title that matches exactly ONE
//     in-stock listing counts; anything ambiguous stays unresolved.
//
// Unresolved items (sold, ended, never on eBay) keep their /products page.

import { and, gt, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { ebayListings } from "@/db/schema";
import { ebayItemIdFromUrl } from "@/lib/ebay/store-url";

export type CapturedItemRef = {
  id: string;
  title: string;
  marketplaceUrls: unknown;
};

/** Same shape on both sides of the title comparison. */
export function titleKey(title: string): string {
  return title
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/** SQL twin of titleKey for ebay_listings.title. */
const listingTitleKey = sql<string>`lower(btrim(regexp_replace(replace(${ebayListings.title}, '&amp;', '&'), '\\s+', ' ', 'g')))`;

/**
 * Map of items.id → the eBay item id of its in-stock listing. Items with
 * no in-stock listing are simply absent. Never throws: on a database
 * error it returns what it has, and the caller falls back to /products.
 */
export async function resolveLiveListingIds(
  rows: CapturedItemRef[]
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (rows.length === 0) return out;
  try {
    // 1. By the eBay id on the capture row.
    const idByRow = new Map<string, string>();
    for (const r of rows) {
      const urls = (r.marketplaceUrls as Record<string, string> | null) ?? {};
      const ebayId = ebayItemIdFromUrl(urls.ebay);
      if (ebayId) idByRow.set(r.id, ebayId);
    }
    const wanted = [...new Set(idByRow.values())];
    const live = new Set<string>();
    if (wanted.length > 0) {
      const found = await db
        .select({ itemId: ebayListings.itemId })
        .from(ebayListings)
        .where(and(gt(ebayListings.quantity, 0), inArray(ebayListings.itemId, wanted)));
      for (const f of found) live.add(f.itemId);
    }
    for (const [rowId, ebayId] of idByRow) {
      if (live.has(ebayId)) out.set(rowId, ebayId);
    }

    // 2. By exact, unambiguous title for the rest.
    const rest = rows.filter((r) => !out.has(r.id) && titleKey(r.title).length > 0);
    if (rest.length === 0) return out;
    const keys = [...new Set(rest.map((r) => titleKey(r.title)))];
    const matches = await db
      .select({ itemId: ebayListings.itemId, key: listingTitleKey })
      .from(ebayListings)
      .where(and(gt(ebayListings.quantity, 0), inArray(listingTitleKey, keys)));
    const idsByKey = new Map<string, string[]>();
    for (const m of matches) {
      const arr = idsByKey.get(m.key) ?? [];
      arr.push(m.itemId);
      idsByKey.set(m.key, arr);
    }
    // A listing already claimed in step 1 belongs to that item, and two
    // capture rows with the same title can't both own one listing.
    const claimed = new Set(out.values());
    const rowsByKey = new Map<string, CapturedItemRef[]>();
    for (const r of rest) {
      const k = titleKey(r.title);
      rowsByKey.set(k, [...(rowsByKey.get(k) ?? []), r]);
    }
    for (const [k, sameTitle] of rowsByKey) {
      const ids = (idsByKey.get(k) ?? []).filter((id) => !claimed.has(id));
      if (sameTitle.length === 1 && ids.length === 1) out.set(sameTitle[0].id, ids[0]);
    }
  } catch (err) {
    console.error("[live-listing] lookup failed", err);
  }
  return out;
}

/** One item's in-stock eBay listing id, or null. */
export async function resolveLiveListingId(row: CapturedItemRef): Promise<string | null> {
  return (await resolveLiveListingIds([row])).get(row.id) ?? null;
}
