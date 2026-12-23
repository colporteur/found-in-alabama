// The second invoice label for marketplace orders (Dec 19, 2026). Page one
// is crowded, so a package sold on eBay, Depop, Poshmark, Mercari, Whatnot
// or HipPostcard can carry a second 4 × 6 label that:
//   - asks the buyer to follow us there (venuePitch: on eBay, save the
//     seller, which also signs them up for the store newsletter),
//   - names a few items from the shelf page one already recommends,
//   - gives the "We buy" line room to be read.
//
// Todd's choices: text only to start (photos are a tick box, to compare on
// a test print); the items are "on eBay or" his own site; the QR code goes
// to his own site, which links to every marketplace he sells on.
//
// Items are priced like what the buyer just bought (half to double the
// middle price of their order), Just in first within that band (first listed
// in the last 30 days and not a Nifty recreate, the newsletter rule), then
// closest in price. Nothing here is ever described as new on the label, so
// older stock may fill the list.
//
// Off eBay, only items with a live listing on that marketplace are named,
// at that marketplace's price, so "find these in our Depop shop" is true.
//
// The label's QR code goes to our page on that marketplace: page one's
// coupon box already carries the QR code to Todd's own site.

import { db } from "@/db";
import { sql } from "drizzle-orm";
import { JUST_IN_DAYS } from "@/lib/ebay/newsletter-core";

import { choosePicks, PRICE_BAND, withDescendants, type Page2Item } from "./invoice-page2-core";

/** Where the second label's QR code leads: the Alabama Collects eBay store. */
export const EBAY_STORE_URL = `https://www.ebay.com/str/${process.env.EBAY_STORE_USERNAME || "yellowhammeryields"}`;

export * from "./invoice-page2-core";

const cache = new Map<string, Promise<Page2Item[]>>();

/**
 * In-stock listings on a shelf (a category and all under it; null = the
 * whole store). Off eBay, only those live on `venue`, at its price. With a
 * target price: those from half to double it first, Just in first among
 * them, then closest in price. Without one: Just in first, then by price.
 */
async function candidates(categoryIds: string[] | null, venue: string, target: number | null, extra = sql``): Promise<Page2Item[]> {
  if (categoryIds && !categoryIds.length) return [];
  const onShelf = categoryIds
    ? (() => {
        const ids = sql.join(categoryIds.map((c) => sql`${c}`), sql`, `);
        return sql`AND (l.store_category_1_id IN (${ids}) OR l.store_category_2_id IN (${ids}))`;
      })()
    : sql``;
  const there =
    venue === "ebay"
      ? sql`CROSS JOIN LATERAL (SELECT NULL::numeric AS price) v`
      : sql`JOIN LATERAL (
          SELECT vl.price FROM registry_items r JOIN venue_listings vl ON vl.registry_item_id = r.id
          WHERE r.primary_ebay_item_id = l.item_id AND vl.venue = ${venue} AND vl.status = 'live'
          LIMIT 1) v ON true`;
  const order = target
    ? sql`(c.price IS NOT NULL AND c.price BETWEEN ${target * PRICE_BAND.low} AND ${target * PRICE_BAND.high}) DESC, c.just_in DESC,
          abs(ln(GREATEST(c.price, 0.01)::float8 / ${target}::float8)) ASC NULLS LAST`
    : sql`c.just_in DESC, c.price DESC NULLS LAST`;
  const res = (await db.execute(sql`
    SELECT c.id, c.title, c.price::text AS price, c.img FROM (
      SELECT l.item_id AS id, l.title, COALESCE(v.price, l.price) AS price, l.primary_image_url AS img,
        (l.start_time > ((date_trunc('day', now() AT TIME ZONE 'America/Chicago') - make_interval(days => ${JUST_IN_DAYS})) AT TIME ZONE 'America/Chicago')
          AND NOT EXISTS (
            SELECT 1 FROM registry_items r JOIN registry_items x ON x.title_normalized = r.title_normalized
            WHERE r.primary_ebay_item_id = l.item_id
              AND x.primary_ebay_item_id IS NOT NULL AND x.primary_ebay_item_id <> l.item_id
              AND x.created_at < l.start_time - interval '3 days'
          )) AS just_in
      FROM ebay_listings l
      ${there}
      WHERE l.quantity > 0 ${onShelf} ${extra}
    ) c
    ORDER BY ${order}
    LIMIT 40
  `)) as unknown as { rows?: Record<string, unknown>[] };
  return (res.rows ?? []).map((r) => ({
    id: String(r.id),
    title: String(r.title ?? ""),
    price: r.price == null ? null : String(r.price),
    img: r.img == null ? null : String(r.img),
  }));
}

/**
 * A few items to name on a package's second label: from the shelf the
 * invoice recommends (the whole store when it recommends none), listed on
 * the marketplace the buyer used, priced like what they bought (`target`,
 * see typicalPrice) when that is known.
 */
export async function page2Picks(opts: {
  venue: string;
  categoryId: string | null;
  cats: { categoryId: string; parentCategoryId: string | null }[];
  boughtTitles: string[];
  target?: number | null;
  limit?: number;
}): Promise<Page2Item[]> {
  const target = opts.target && opts.target > 0 ? Math.round(opts.target * 100) / 100 : null;
  const key = `${opts.venue}|${opts.categoryId ?? ""}|${target ?? ""}`;
  if (!cache.has(key)) {
    cache.set(
      key,
      candidates(opts.categoryId ? withDescendants(opts.cats, opts.categoryId) : null, opts.venue, target).catch((err) => {
        console.error("[invoice page 2] picks failed", err);
        return [];
      })
    );
    // Counts and prices move; don't keep a list past this request for long.
    setTimeout(() => cache.delete(key), 60_000).unref?.();
  }
  return choosePicks(await cache.get(key)!, opts.boughtTitles, opts.limit ?? 4);
}

/**
 * For the "Choose items" list on the invoice screen: anything in stock whose
 * title has every word typed, on the marketplace the buyer used, nearest
 * their price first.
 */
export async function page2Search(venue: string, q: string, target: number | null): Promise<Page2Item[]> {
  const words = q.trim().split(/\s+/).filter(Boolean).slice(0, 8);
  if (!words.length) return [];
  const like = words.map((w) => sql`AND l.title ILIKE ${`%${w.replace(/[\\%_]/g, "\\$&")}%`}`);
  return choosePicks(await candidates(null, venue, target && target > 0 ? target : null, sql.join(like, sql` `)), [], 40);
}

/** Which of these eBay item numbers can still be bought on `venue`. */
export async function page2Live(venue: string, ids: string[]): Promise<string[]> {
  const clean = ids.filter((x) => /^\d{6,20}$/.test(x)).slice(0, 100);
  if (!clean.length) return [];
  const list = sql.join(clean.map((x) => sql`${x}`), sql`, `);
  const there =
    venue === "ebay"
      ? sql``
      : sql`AND EXISTS (SELECT 1 FROM registry_items r JOIN venue_listings vl ON vl.registry_item_id = r.id
              WHERE r.primary_ebay_item_id = l.item_id AND vl.venue = ${venue} AND vl.status = 'live')`;
  const res = (await db.execute(sql`SELECT l.item_id AS id FROM ebay_listings l WHERE l.quantity > 0 AND l.item_id IN (${list}) ${there}`)) as unknown as {
    rows?: Record<string, unknown>[];
  };
  return (res.rows ?? []).map((r) => String(r.id));
}
