// GET /api/tes/merchant-feed — Google Merchant Center product feed for
// The Ephemeral State. Emits Google Shopping RSS 2.0 (xmlns:g) for every
// in-stock item in the TES segment. Merchant Center fetches this URL on
// a daily schedule, so it's generated fresh from the mirror on demand.
//
// Vintage/one-of-a-kind rules: condition=used, identifier_exists=false
// (no GTIN/MPN/brand exists for a 1948 postcard). g:price is the price
// this site actually charges (discount already applied). Per-item shipping is
// the first-item rate of the item's ship class — for a single-item order
// that's exactly what the buyer pays; multi-item carts only get cheaper.

import { NextResponse } from "next/server";
import { FEED_DESCRIPTION_CHARS, feedPart, inPart } from "@/lib/merchant-feed";
import { asc, gt, inArray, and, or } from "drizzle-orm";
import { db } from "@/db";
import { ebayListings } from "@/db/schema";
import { getOnSaleLookup } from "@/lib/ebay/active-sales";
import { decodeEntities } from "@/lib/ebay/entities";
import {
  bestDiscountPercent,
  discountedPrice,
  getTesDiscountPercent,
} from "@/lib/tes/discount";
import { loadTesCategories, tesQualifyingSet } from "@/lib/tes/item-detail";
import { plainTextFromHtml } from "@/lib/tes/sanitize";
import { listRnrHomeItemIds } from "@/lib/rnr/storefront";
import { SITES } from "@/lib/sites";
import {
  SHIP_SCHEDULE,
  itemShipClass,
} from "@/lib/tes/shipping";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BASE = "https://theephemeralstate.com";
const MAX_ADDITIONAL_IMAGES = 10; // Google's limit per item

/** Escape a string for use inside an XML text node or attribute. */
function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function tag(name: string, value: string): string {
  return `<${name}>${esc(value)}</${name}>`;
}

export async function GET(req: Request) {
  const part = feedPart(req.url);
  const [cats, onSale, flatPct] = await Promise.all([
    loadTesCategories(),
    getOnSaleLookup(),
    getTesDiscountPercent(),
  ]);
  const qualifying = [...tesQualifyingSet(cats)];
  const classByCat = new Map(cats.map((c) => [c.categoryId, c.shipClass]));

  const rows =
    qualifying.length > 0
      ? await db
          .select({
            itemId: ebayListings.itemId,
            title: ebayListings.title,
            price: ebayListings.price,
            description: ebayListings.description,
            primaryImageUrl: ebayListings.primaryImageUrl,
            imageUrls: ebayListings.imageUrls,
            storeCategory1Id: ebayListings.storeCategory1Id,
            storeCategory2Id: ebayListings.storeCategory2Id,
            shippingServices: ebayListings.shippingServices,
            stampOk: ebayListings.stampOk,
          })
          .from(ebayListings)
          .where(
            and(
              gt(ebayListings.quantity, 0),
              or(
                inArray(ebayListings.storeCategory1Id, qualifying),
                inArray(ebayListings.storeCategory2Id, qualifying)
              )
            )
          )
          .orderBy(asc(ebayListings.itemId))
      : [];

  const items: string[] = [];
  // Once Revelry & Reverence is live, the items that live there (religion
  // books, hymnals...) go in its feed only, so one piece is not submitted
  // by two Merchant Center accounts.
  const rnrHome = new Set(SITES.rnr.live ? await listRnrHomeItemIds().catch(() => [] as string[]) : []);
  for (const row of inPart(rows, part)) {
    if (rnrHome.has(String(row.itemId))) continue;
    const price = row.price != null ? parseFloat(row.price) : NaN;
    if (!Number.isFinite(price) || price <= 0) continue;

    // Google requires an image; skip the (rare) row that has none.
    const gallery = Array.isArray(row.imageUrls)
      ? (row.imageUrls as string[]).filter(
          (u) => typeof u === "string" && u.startsWith("http")
        )
      : [];
    const image = gallery[0] ?? row.primaryImageUrl;
    if (!image) continue;
    const additional = (gallery.length > 0 ? gallery.slice(1) : []).slice(
      0,
      MAX_ADDITIONAL_IMAGES
    );

    // Mirror strings are XML-escaped at capture time (entity processing is
    // off in the Trading parser) — decode to real text, then esc() re-escapes
    // exactly once for this document.
    const title = decodeEntities(row.title).trim().slice(0, 150);
    const description = row.description
      ? plainTextFromHtml(decodeEntities(row.description), FEED_DESCRIPTION_CHARS)
      : title;

    // The site's effective price (same as the product page and checkout).
    const badge =
      onSale.byListingId.get(row.itemId) ??
      (row.storeCategory1Id
        ? onSale.byCategoryId.get(row.storeCategory1Id)
        : undefined) ??
      (row.storeCategory2Id
        ? onSale.byCategoryId.get(row.storeCategory2Id)
        : undefined) ??
      null;
    // Effective discount: sale badge vs. the store-wide flat percent —
    // larger wins, never stacked.
    const pct = bestDiscountPercent(flatPct, badge?.discountPercent);
    const salePrice = pct > 0 ? discountedPrice(price, pct) : null;

    const shipClass = itemShipClass(
      row.storeCategory1Id ? classByCat.get(row.storeCategory1Id) : undefined,
      row.storeCategory2Id ? classByCat.get(row.storeCategory2Id) : undefined,
      { services: row.shippingServices, stampOk: row.stampOk }
    );
    const shipPrice = SHIP_SCHEDULE[shipClass].first;

    items.push(
      [
        `<item>`,
        tag("g:id", row.itemId),
        tag("g:title", title),
        tag("g:description", description || title),
        tag("g:link", `${BASE}/item/${row.itemId}`),
        tag("g:image_link", image),
        ...additional.map((u) => tag("g:additional_image_link", u)),
        // The price this site charges. No g:sale_price: the "regular" price
        // would be the eBay price, which Google doesn't accept as a
        // reference price (it must be a price charged on this site), and a
        // permanent strike-through reads as a misleading discount.
        tag("g:price", `${(salePrice != null && salePrice < price ? salePrice : price).toFixed(2)} USD`),
        tag("g:availability", "in_stock"),
        tag("g:condition", "used"),
        tag("g:identifier_exists", "false"),
        `<g:shipping>`,
        tag("g:country", "US"),
        tag("g:service", "Standard"),
        tag("g:price", `${shipPrice.toFixed(2)} USD`),
        `</g:shipping>`,
        `</item>`,
      ].join("")
    );
  }

  const xml = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">`,
    `<channel>`,
    tag("title", "The Ephemeral State"),
    tag("link", BASE),
    tag(
      "description",
      "Vintage ephemera, postcards, photographs, and paper collectibles from every state."
    ),
    ...items,
    `</channel>`,
    `</rss>`,
    ``,
  ].join("\n");

  return new NextResponse(xml, {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400",
    },
  });
}
