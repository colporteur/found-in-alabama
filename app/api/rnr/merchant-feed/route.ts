// GET /api/rnr/merchant-feed — Google Merchant Center product feed for
// Revelry & Reverence (revelryandreverence.com). Same RSS 2.0 (xmlns:g)
// format as /api/fia/merchant-feed and /api/tes/merchant-feed.
//
// Which items: every in-stock listing whose HOME store is R&R
// (listRnrHomeItemIds: records, discs, religion books, hymnals...) and that
// can be bought here. Sheet music is shown on R&R but lives at The
// Ephemeral State, so it stays in the TES feed; each piece is submitted by
// one Merchant Center account only.
//
// Empty until the store is live (SITES.rnr.live): nothing is submitted for
// pages the public cannot open.
//
// Prices and shipping: the Found in Alabama price and one-item quote, the
// same numbers as the R&R product page and checkout.

import { NextResponse } from "next/server";
import { FEED_DESCRIPTION_CHARS, feedPart, inPart } from "@/lib/merchant-feed";
import { asc, gt } from "drizzle-orm";
import { db } from "@/db";
import { ebayListings } from "@/db/schema";
import { decodeEntities } from "@/lib/ebay/entities";
import { plainTextFromHtml } from "@/lib/tes/sanitize";
import { listRnrHomeItemIds } from "@/lib/rnr/storefront";
import { SITES } from "@/lib/sites";
import {
  fiaItemFacts,
  fiaListingColumns,
  loadFiaPricingContext,
} from "@/lib/fia/catalog";
import { singleItemShipping } from "@/lib/fia/shipping";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BASE = SITES.rnr.url;
const MAX_ADDITIONAL_IMAGES = 10;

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
  const live = SITES.rnr.live;
  const [ctx, homeIds] = await Promise.all([
    loadFiaPricingContext(),
    live ? listRnrHomeItemIds() : Promise.resolve([] as string[]),
  ]);
  const home = new Set(homeIds);

  const rows = !live ? [] : await db
    .select({
      ...fiaListingColumns,
      description: ebayListings.description,
      imageUrls: ebayListings.imageUrls,
    })
    .from(ebayListings)
    .where(gt(ebayListings.quantity, 0))
    .orderBy(asc(ebayListings.itemId));

  const items: string[] = [];
  for (const row of inPart(rows, part)) {
    const facts = fiaItemFacts(row, ctx);
    if (!facts || !facts.directSale || facts.price <= 0) continue;
    if (!home.has(String(facts.itemId))) continue; // another store's item

    const gallery = Array.isArray(row.imageUrls)
      ? (row.imageUrls as string[]).filter(
          (u) => typeof u === "string" && u.startsWith("http")
        )
      : [];
    const image = gallery[0] ?? row.imageUrl;
    if (!image) continue;
    const additional = gallery.slice(1, 1 + MAX_ADDITIONAL_IMAGES);

    const ship = singleItemShipping(facts.ship, facts.price, ctx.settings);
    if (!ship.ok) continue; // can't be quoted → can't be bought here

    const title = facts.title.trim().slice(0, 150);
    const description = row.description
      ? plainTextFromHtml(decodeEntities(row.description), FEED_DESCRIPTION_CHARS)
      : title;

    items.push(
      [
        `<item>`,
        tag("g:id", `REV-${facts.itemId}`),
        tag("g:title", title),
        tag("g:description", description || title),
        tag("g:link", `${BASE}/item/${facts.itemId}`),
        tag("g:image_link", image),
        ...additional.map((u) => tag("g:additional_image_link", u)),
        tag("g:price", `${facts.price.toFixed(2)} USD`),
        tag("g:availability", "in_stock"),
        tag("g:condition", "used"),
        tag("g:identifier_exists", "false"),
        `<g:shipping>`,
        tag("g:country", "US"),
        tag("g:service", "Standard"),
        tag("g:price", `${ship.shipping.toFixed(2)} USD`),
        `</g:shipping>`,
        `</item>`,
      ].join("")
    );
  }

  const xml = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">`,
    `<channel>`,
    tag("title", SITES.rnr.name),
    tag("link", BASE),
    tag(
      "description",
      "Records, CDs, movies, hymnals, Bibles and church books, shipped from Lineville, Alabama."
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
