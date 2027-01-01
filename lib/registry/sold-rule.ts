// When does FIA count an item as sold? (Jan 2027, docs/SOLD-STATUS.md)
//
// Two sources, either is enough:
//
//  1. Nifty's per-marketplace statuses (captureIsSold). Nifty files an item
//     under Listed while ANY marketplace still says Listed, and the suspended
//     Etsy shop says Listed forever. So a sold item can sit in the Listed view
//     and never appear in Sold. Etsy is ignored here.
//  2. FIA's own sale record (standingSale). A matched sale stands until the
//     item is really back in stock: a capture that still says "Listed" is
//     not evidence of that.
//
// No imports: shared by the sync SQL, the capture route, checkout and tests.

type Leg = { status?: string | null } | null | undefined;

/** Is this captured Nifty item sold, whatever tab Nifty files it under? */
export function captureIsSold(status: string | null | undefined, marketplaces: Record<string, Leg>): boolean {
  if ((status ?? "").toUpperCase() === "SOLD") return true;
  const legs = Object.entries(marketplaces)
    .filter(([name, leg]) => leg && name.trim().toLowerCase() !== "etsy")
    .map(([, leg]) => (leg?.status ?? "").toUpperCase());
  return legs.includes("SOLD") && legs.every((s) => s === "SOLD" || s === "DELISTED" || s === "ENDED");
}

/**
 * SQL: sale `s` of registry item `r` still stands.
 *
 * Doesn't count: one unit of multi-quantity stock, and old sales matched by
 * title for history only. Stops standing when an eBay listing of the item is
 * in stock AND that means it came back: the sale was on eBay itself
 * (restocked), the listing started after the sale (returned and relisted), or
 * there are several units. The listing may be linked to the item already or
 * only be in Nifty's latest capture of it (a relist has a new eBay id, and
 * the sync links it a step later). An older eBay listing still up after a sale
 * somewhere else is a missed delist, not stock.
 */
export const SALE_STANDS = `(
  s.registry_item_id = r.id AND s.status = 'matched'
  AND COALESCE(s.note, '') NOT LIKE 'Multi-quantity%' AND COALESCE(s.note, '') NOT LIKE 'Older sale%'
  AND NOT EXISTS (
    SELECT 1 FROM ebay_listings be
    WHERE be.item_id IN (
        SELECT bv.venue_listing_id FROM venue_listings bv WHERE bv.venue = 'ebay' AND bv.registry_item_id = r.id
        UNION ALL
        SELECT substring(bi.marketplace_urls->>'ebay' from '/itm/(\\d+)') FROM items bi WHERE bi.id = r.nifty_item_ref)
      AND be.quantity > 0
      AND (s.venue = 'ebay' OR be.quantity > 1 OR be.start_time > COALESCE(s.sold_at, s.detected_at))))`;

/** SQL: registry item `r` has a sale that still stands. */
export const STANDING_SALE = `EXISTS (SELECT 1 FROM sale_events s WHERE ${SALE_STANDS})`;
