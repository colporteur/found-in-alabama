// Public storefront data — a browse-by-category view over the local
// ebay_listings mirror (synced from the eBay store). Powers /shop and
// /shop/[category].
//
// Categories come from ebay_store_categories; item membership and counts
// come from ebay_listings (a listing belongs to a category if either of
// its two store-category slots matches). The "Other" bucket — items the
// categorizer hasn't sorted yet — is surfaced as "Not Yet Sorted". (It
// was called "New Arrivals" until Dec 2026; that name now belongs to the
// /shop/new-arrivals page, the newest listings across the whole store —
// see getNewArrivals below. The flag is still called isNewArrivals.)
//
// Every "Buy" link points at the real eBay listing; this is a discovery
// layer, not a checkout. On-sale badges reuse lib/ebay/active-sales.

import { and, asc, desc, eq, gt, ilike, inArray, isNotNull, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { ebayListings, ebayStoreCategories, items } from "@/db/schema";
import { getOnSaleLookup, type SaleBadge } from "@/lib/ebay/active-sales";
import { ebayItemIdFromUrl } from "@/lib/ebay/store-url";
import { itemShipClass, type ShipClass } from "@/lib/tes/shipping";
import { siteSets, type SiteKey } from "@/lib/sites";

/** Other marketplaces we cross-link to (eBay is the card's main link). */
export const OTHER_MARKETPLACES: { key: string; label: string }[] = [
  { key: "etsy", label: "Etsy" },
  { key: "poshmark", label: "Poshmark" },
  { key: "mercari", label: "Mercari" },
  { key: "depop", label: "Depop" },
  { key: "whatnot", label: "Whatnot" },
];

export type MarketplaceLink = { label: string; url: string };

/** The New Arrivals page: newest listings store-wide, not a category. */
export const NEW_ARRIVALS_SLUG = "new-arrivals";
export const NEW_ARRIVALS_NAME = "New Arrivals";
export const NEW_ARRIVALS_LIMIT = 300;
/** Display name and slug of the Other bucket (uncategorized stock). */
export const UNSORTED_SLUG = "not-yet-sorted";
export const UNSORTED_NAME = "Not Yet Sorted";

/**
 * Which storefront is asking. "fia" (default) = foundinalabama.com, all
 * categories. "tes" = theephemeralstate.com — only categories flagged
 * isEphemeralState (or descended from a flagged one), and no New
 * Arrivals bucket (uncategorized stock isn't necessarily ephemera).
 */
export type StorefrontSegment = "fia" | "tes";
export type StorefrontOpts = { segment?: StorefrontSegment };

export type StorefrontCategory = {
  categoryId: string;
  /** Real category IDs included by a combined state shelf. */
  categoryIds?: string[];
  name: string;
  slug: string;
  count: number;
  /** True for the Other bucket (shown as "Not Yet Sorted"). */
  isNewArrivals: boolean;
  parentCategoryId: string | null;
  /** In-stock items in this category currently on sale. */
  onSaleCount: number;
  /** True when an active sale covers the whole category. */
  wholeCategoryOnSale: boolean;
  /** Representative thumbnail (newest in-stock item in the category). */
  imageUrl: string | null;
  /**
   * TES navigation split: true when the category is a place — under the
   * "Found in Other States" parent (50 states + Districts & Territories)
   * or the standalone "Alabama" tree. Everything else is an ephemera type.
   */
  isState: boolean;
  /** Decoded display name of the parent category (null for top-level). */
  parentName: string | null;
};

/** A top-level category plus any child categories nested under it. */
export type StorefrontCategoryGroup = StorefrontCategory & {
  children: StorefrontCategory[];
};

/**
 * Decode the HTML entities eBay's XML leaves in category names
 * (e.g. "Books &amp; Ephemera" → "Books & Ephemera") so they render
 * as real characters.
 */
export function decodeEntities(s: string): string {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&apos;/g, "'");
}

/** URL-safe slug from a category name. */
export function slugifyCategory(name: string): string {
  return name
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

/** In-stock listings only (quantity > 0). */
function inStock() {
  return gt(ebayListings.quantity, 0);
}

/**
 * All categories that currently have at least one in-stock listing,
 * with counts. Not Yet Sorted (the Other bucket) is always last.
 */
export async function getStorefrontCategories(
  opts: StorefrontOpts = {}
): Promise<StorefrontCategory[]> {
  const segment: StorefrontSegment = opts.segment ?? "fia";
  const [cats, listingCats, onSale] = await Promise.all([
    db
      .select({
        categoryId: ebayStoreCategories.categoryId,
        name: ebayStoreCategories.name,
        order: ebayStoreCategories.order,
        parentCategoryId: ebayStoreCategories.parentCategoryId,
        isOtherBucket: ebayStoreCategories.isOtherBucket,
        isEphemeralState: ebayStoreCategories.isEphemeralState,
      })
      .from(ebayStoreCategories),
    db
      .select({
        itemId: ebayListings.itemId,
        cat1: ebayListings.storeCategory1Id,
        cat2: ebayListings.storeCategory2Id,
        imageUrl: ebayListings.primaryImageUrl,
        startTime: ebayListings.startTime,
      })
      .from(ebayListings)
      .where(inStock()),
    getOnSaleLookup(),
  ]);

  // Per category: count, on-sale count, and a representative image
  // (newest in-stock item that has a photo).
  const countById = new Map<string, number>();
  const onSaleCountById = new Map<string, number>();
  const repImageById = new Map<string, { t: number; url: string }>();
  for (const l of listingCats) {
    const seen = new Set<string>();
    if (l.cat1) seen.add(l.cat1);
    if (l.cat2) seen.add(l.cat2);
    const itemOnSaleByListing = onSale.byListingId.has(l.itemId);
    const t = l.startTime ? new Date(l.startTime).getTime() : 0;
    for (const c of seen) {
      countById.set(c, (countById.get(c) ?? 0) + 1);
      if (itemOnSaleByListing || onSale.byCategoryId.has(c)) {
        onSaleCountById.set(c, (onSaleCountById.get(c) ?? 0) + 1);
      }
      if (l.imageUrl) {
        const cur = repImageById.get(c);
        if (!cur || t > cur.t) repImageById.set(c, { t, url: l.imageUrl });
      }
    }
  }
  const otherId = cats.find((c) => c.isOtherBucket)?.categoryId ?? null;

  // TES membership: a category qualifies if it is flagged isEphemeralState
  // or any ancestor is (flagging "Found in Other States" once covers all
  // its state children). Walk each category's parent chain against the
  // flagged set; category rows are a few hundred at most, so this is cheap.
  const tesQualifies = (() => {
    if (segment !== "tes") return null;
    const parentById = new Map(
      cats.map((c) => [c.categoryId, c.parentCategoryId])
    );
    const flagged = new Set(
      cats.filter((c) => c.isEphemeralState).map((c) => c.categoryId)
    );
    const qualifies = new Set<string>();
    for (const c of cats) {
      let cur: string | null = c.categoryId;
      let hops = 0;
      while (cur != null && hops < 20) {
        if (flagged.has(cur)) {
          qualifies.add(c.categoryId);
          break;
        }
        cur = parentById.get(cur) ?? null;
        hops++;
      }
    }
    return qualifies;
  })();

  // State detection (for the TES states/types navigation split): a
  // category is a "state" if it, or any ancestor, is the "Found in Other
  // States" parent or is named exactly "Alabama".
  const parentById = new Map(
    cats.map((c) => [c.categoryId, c.parentCategoryId])
  );
  const displayNameById = new Map(
    cats.map((c) => [c.categoryId, decodeEntities(c.name).trim()])
  );
  const nameById = new Map(
    [...displayNameById].map(([id, n]) => [id, n.toLowerCase()])
  );
  const isStateCat = (id: string): boolean => {
    let cur: string | null = id;
    let hops = 0;
    while (cur != null && hops < 20) {
      const n = nameById.get(cur) ?? "";
      if (/\bother states\b/.test(n) || n === "alabama") return true;
      cur = parentById.get(cur) ?? null;
      hops++;
    }
    return false;
  };

  // Slug uniqueness: append the id if two categories slugify the same.
  const slugSeen = new Map<string, number>();
  const result: StorefrontCategory[] = [];
  for (const cat of cats) {
    const isNewArrivals = cat.isOtherBucket;
    // TES: no Other bucket, and only qualifying categories.
    if (tesQualifies && (isNewArrivals || !tesQualifies.has(cat.categoryId)))
      continue;
    const count = countById.get(cat.categoryId) ?? 0;
    if (count === 0) continue; // hide empty categories
    let displayName = isNewArrivals
      ? UNSORTED_NAME
      : decodeEntities(cat.name);
    if (segment === "tes" && displayName.trim().toLowerCase() === "alabama") {
      displayName = `Alabama ${displayNameById.get(cat.parentCategoryId ?? "") ?? "Collection"}`;
    }
    // "New Arrivals" is the newest-listings page and "Not Yet Sorted" is
    // the Other bucket — never show a real category under either name
    // (e.g. a stale, since-deleted eBay one); its URL would collide.
    if (
      !isNewArrivals &&
      (displayName === NEW_ARRIVALS_NAME || displayName === UNSORTED_NAME)
    )
      continue;
    let slug = isNewArrivals ? UNSORTED_SLUG : slugifyCategory(displayName);
    const seen = slugSeen.get(slug) ?? 0;
    slugSeen.set(slug, seen + 1);
    if (seen > 0 && !isNewArrivals) slug = `${slug}-${cat.categoryId}`;
    result.push({
      categoryId: cat.categoryId,
      name: displayName,
      slug,
      count,
      isNewArrivals,
      parentCategoryId: cat.parentCategoryId,
      onSaleCount: onSaleCountById.get(cat.categoryId) ?? 0,
      wholeCategoryOnSale: onSale.byCategoryId.has(cat.categoryId),
      imageUrl: repImageById.get(cat.categoryId)?.url ?? null,
      isState: isStateCat(cat.categoryId),
      parentName:
        cat.parentCategoryId != null
          ? displayNameById.get(cat.parentCategoryId) ?? null
          : null,
    });
  }

  // Named categories alphabetical; Not Yet Sorted pinned last.
  result.sort((a, b) => {
    if (a.isNewArrivals) return 1;
    if (b.isNewArrivals) return -1;
    return a.name.localeCompare(b.name);
  });
  // Defensive: if the Other bucket exists but somehow wasn't counted by
  // category slot, surface it anyway when it has stock. (FIA only — the
  // TES storefront never shows it.)
  if (!tesQualifies && otherId && !result.some((r) => r.isNewArrivals)) {
    const n = countById.get(otherId) ?? 0;
    if (n > 0) {
      result.push({
        categoryId: otherId,
        name: UNSORTED_NAME,
        slug: UNSORTED_SLUG,
        count: n,
        isNewArrivals: true,
        parentCategoryId: null,
        onSaleCount: onSaleCountById.get(otherId) ?? 0,
        wholeCategoryOnSale: onSale.byCategoryId.has(otherId),
        imageUrl: repImageById.get(otherId)?.url ?? null,
        isState: false,
        parentName: null,
      });
    }
  }
  return result;
}

/**
 * Categories nested into top-level groups with their children. A parent
 * with no direct stock still appears if any child has stock. Not Yet
 * Sorted is pinned last.
 */
export async function getStorefrontCategoryTree(
  opts: StorefrontOpts = {}
): Promise<StorefrontCategoryGroup[]> {
  const flat = await getStorefrontCategories(opts);
  // eBay keeps Alabama stock in several type branches. Present one state
  // shelf while retaining each real category as a directly browsable child.
  const alabama = opts.segment === "tes"
    ? flat.filter((c) => /\balabama\b/i.test(c.name))
    : [];
  const alabamaIds = new Set(alabama.map((c) => c.categoryId));
  const byId = new Map(flat.map((c) => [c.categoryId, c]));
  const childrenByParent = new Map<string, StorefrontCategory[]>();
  const topLevel: StorefrontCategory[] = [];

  for (const cat of flat) {
    if (alabamaIds.has(cat.categoryId)) continue;
    const parentExists =
      cat.parentCategoryId != null && byId.has(cat.parentCategoryId);
    if (parentExists) {
      const arr = childrenByParent.get(cat.parentCategoryId!) ?? [];
      arr.push(cat);
      childrenByParent.set(cat.parentCategoryId!, arr);
    } else {
      // Promoted child: its parent card isn't shown (no stock / not in
      // this segment), so it floats to the top level. Append the parent
      // name so near-duplicate child names ("US Views" under Postcards
      // vs Photos) stay distinguishable — except under the "Found in
      // Other States" umbrella, where the states section already says it.
      const orphanedChild =
        cat.parentCategoryId != null &&
        cat.parentName != null &&
        !/\bother states\b/i.test(cat.parentName);
      topLevel.push(
        orphanedChild ? { ...cat, name: `${cat.name} [${cat.parentName}]` } : cat
      );
    }
  }

  const groups: StorefrontCategoryGroup[] = topLevel.map((cat) => {
    const children = (childrenByParent.get(cat.categoryId) ?? []).sort((a, b) =>
      a.name.localeCompare(b.name)
    );
    // A parent with no direct photo borrows its first child's.
    const imageUrl =
      cat.imageUrl ?? children.find((c) => c.imageUrl)?.imageUrl ?? null;
    return { ...cat, imageUrl, children };
  });
  if (alabama.length > 0) {
    const categoryIds = [...alabamaIds];
    const [listings, onSale] = await Promise.all([
      db.select({
        itemId: ebayListings.itemId,
        cat1: ebayListings.storeCategory1Id,
        cat2: ebayListings.storeCategory2Id,
        imageUrl: ebayListings.primaryImageUrl,
      }).from(ebayListings).where(and(inStock(), or(
        inArray(ebayListings.storeCategory1Id, categoryIds),
        inArray(ebayListings.storeCategory2Id, categoryIds)
      ))).orderBy(desc(ebayListings.startTime)),
      getOnSaleLookup(),
    ]);
    const onSaleCount = listings.filter((l) =>
      onSale.byListingId.has(l.itemId) ||
      (l.cat1 && onSale.byCategoryId.has(l.cat1)) ||
      (l.cat2 && onSale.byCategoryId.has(l.cat2))
    ).length;
    groups.push({
      categoryId: "tes-alabama",
      categoryIds,
      name: "Alabama",
      slug: "alabama",
      count: listings.length,
      isNewArrivals: false,
      parentCategoryId: null,
      parentName: null,
      isState: true,
      onSaleCount,
      wholeCategoryOnSale: listings.length > 0 && onSaleCount === listings.length,
      imageUrl: listings.find((l) => l.imageUrl)?.imageUrl ?? null,
      children: alabama,
    });
  }
  groups.sort((a, b) => {
    if (a.isNewArrivals) return 1;
    if (b.isNewArrivals) return -1;
    return a.name.localeCompare(b.name);
  });
  return groups;
}

/** Resolve a URL slug to its category, or null. */
export async function resolveCategorySlug(
  slug: string,
  opts: StorefrontOpts = {}
): Promise<StorefrontCategory | null> {
  if (opts.segment === "tes" && slug === "alabama") {
    return (await getStorefrontCategoryTree(opts)).find((c) => c.slug === slug) ?? null;
  }
  const cats = await getStorefrontCategories(opts);
  return cats.find((c) => c.slug === slug) ?? null;
}

export type StorefrontItem = {
  itemId: string;
  title: string;
  price: string | null;
  imageUrl: string | null;
  ebayUrl: string;
  /** TES cart shipping class (heaviest of the item's store categories). */
  shipClass: ShipClass;
  sale: SaleBadge | null;
  /** Journal post slug when this item came from a documented haul. */
  haulSlug: string | null;
  /** Links to the same item on other marketplaces (Etsy, Poshmark, …). */
  marketplaceLinks: MarketplaceLink[];
};

type ItemMeta = { haulSlug: string | null; marketplaceLinks: MarketplaceLink[] };

/**
 * Map of eBay listing id → { haulSlug, other-marketplace links }, built
 * from the items table (captured by the Nifty extension). Lets the
 * storefront link a listing back to its haul story AND show where else
 * the same item is for sale. Keyed by the eBay item id parsed from each
 * item's marketplaceUrls.ebay.
 *
 * Filtered in SQL to only items that actually carry a haul link or a
 * non-eBay marketplace, so we don't load the whole table.
 */
async function getItemMetaByEbayId(): Promise<Map<string, ItemMeta>> {
  const rows = await db
    .select({
      marketplaceUrls: items.marketplaceUrls,
      haulPostSlug: items.haulPostSlug,
    })
    .from(items)
    .where(
      or(
        isNotNull(items.haulPostSlug),
        sql`jsonb_exists_any(${items.marketplaceUrls}, array['etsy','poshmark','mercari','depop','whatnot'])`
      )
    );
  const map = new Map<string, ItemMeta>();
  for (const r of rows) {
    const urls = (r.marketplaceUrls as Record<string, string>) ?? {};
    const ebayId = ebayItemIdFromUrl(urls.ebay);
    if (!ebayId) continue;
    const links: MarketplaceLink[] = [];
    for (const mp of OTHER_MARKETPLACES) {
      const url = urls[mp.key];
      if (url) links.push({ label: mp.label, url });
    }
    map.set(ebayId, {
      haulSlug: r.haulPostSlug ?? null,
      marketplaceLinks: links,
    });
  }
  return map;
}

/** Listings in one category, newest first, with on-sale badges. */
export async function getCategoryItems(
  category: StorefrontCategory,
  limit = 240
): Promise<StorefrontItem[]> {
  const rows = await db
    .select({
      itemId: ebayListings.itemId,
      title: ebayListings.title,
      price: ebayListings.price,
      imageUrl: ebayListings.primaryImageUrl,
      cat1: ebayListings.storeCategory1Id,
      cat2: ebayListings.storeCategory2Id,
        shipServices: ebayListings.shippingServices,
        stampOk: ebayListings.stampOk,
    })
    .from(ebayListings)
    .where(
      and(
        inStock(),
        or(
          inArray(ebayListings.storeCategory1Id, category.categoryIds ?? [category.categoryId]),
          inArray(ebayListings.storeCategory2Id, category.categoryIds ?? [category.categoryId])
        )
      )
    )
    .orderBy(desc(ebayListings.startTime))
    .limit(limit);

  const [onSale, metaByEbayId, classRows] = await Promise.all([
    getOnSaleLookup(),
    getItemMetaByEbayId(),
    db
      .select({
        categoryId: ebayStoreCategories.categoryId,
        shipClass: ebayStoreCategories.shipClass,
      })
      .from(ebayStoreCategories),
  ]);
  const classByCat = new Map(
    classRows.map((c) => [c.categoryId, c.shipClass])
  );
  return rows.map((r) => {
    const sale =
      onSale.byListingId.get(r.itemId) ??
      (r.cat1 ? onSale.byCategoryId.get(r.cat1) : undefined) ??
      (r.cat2 ? onSale.byCategoryId.get(r.cat2) : undefined) ??
      null;
    const meta = metaByEbayId.get(r.itemId);
    const shipClass = itemShipClass(r.cat1 ? classByCat.get(r.cat1) : undefined, r.cat2 ? classByCat.get(r.cat2) : undefined, { services: r.shipServices, stampOk: r.stampOk });
    return {
      itemId: r.itemId,
      title: r.title,
      price: r.price,
      imageUrl: r.imageUrl,
      ebayUrl: `https://www.ebay.com/itm/${r.itemId}`,
      shipClass,
      sale,
      haulSlug: meta?.haulSlug ?? null,
      marketplaceLinks: meta?.marketplaceLinks ?? [],
    };
  });
}

// ─── New Arrivals ─────────────────────────────────────────────────────────────

/**
 * A relist gets a new eBay item id and a fresh start time, so the start
 * time alone would put old stock back at the top every time it is
 * relisted (in Dec 2026 roughly 7 in 10 of the newest start times were
 * relists). A listing counts as a relist, not a new arrival, when the item
 * registry already had a row with the same title under a different eBay
 * item id more than this many days before the listing started.
 */
const RELIST_GRACE_DAYS = 3;

/**
 * The newest listings, newest first — each store's /shop/new-arrivals
 * page and home-page row. Not a category. Relisted older stock is left
 * out unless includeRelists is set.
 *
 * `site` limits it to what that store shows (lib/sites placeItem):
 *   fia (default) — everything
 *   tes — items in a TES category
 *   rnr — items in an R&R category (not a link-only one), plus any item
 *         flagged religious in the registry
 */
export async function getNewArrivals(
  limit = NEW_ARRIVALS_LIMIT,
  opts: { includeRelists?: boolean; site?: SiteKey } = {}
): Promise<StorefrontItem[]> {
  const conds = [inStock(), isNotNull(ebayListings.startTime)];
  const site = opts.site ?? "fia";
  if (site !== "fia") {
    const cats = await db.select().from(ebayStoreCategories);
    const sets = siteSets(
      cats.map((c) => ({
        categoryId: c.categoryId,
        parentCategoryId: c.parentCategoryId,
        isEphemeralState: c.isEphemeralState,
        isRevelryReverence: c.isRevelryReverence,
        rnrLinkOut: c.rnrLinkOut,
        homeSite: c.homeSite,
      }))
    );
    const ids = [...(site === "tes" ? sets.tes : sets.rnr)];
    const inCats =
      ids.length > 0
        ? or(inArray(ebayListings.storeCategory1Id, ids), inArray(ebayListings.storeCategory2Id, ids))
        : sql`false`;
    conds.push(
      site === "rnr"
        ? sql`(${inCats} OR EXISTS (
            SELECT 1 FROM registry_items rr
            WHERE rr.primary_ebay_item_id = ${ebayListings.itemId} AND rr.is_religious IS TRUE
          ))`
        : inCats!
    );
  }
  if (!opts.includeRelists) {
    // The title is normalized the way registry titles are (lib/sales/parse
    // normalizeTitle), near enough: entity-decoded "&", single spaces, lower.
    conds.push(sql`NOT EXISTS (
      SELECT 1 FROM registry_items r
      WHERE r.title_normalized = lower(btrim(regexp_replace(replace(${ebayListings.title}, '&amp;', '&'), '\\s+', ' ', 'g')))
        AND r.primary_ebay_item_id IS NOT NULL
        AND r.primary_ebay_item_id <> ${ebayListings.itemId}
        AND r.created_at < ${ebayListings.startTime} - interval '${sql.raw(String(RELIST_GRACE_DAYS))} days'
    )`);
  }
  const rows = await db
    .select({ itemId: ebayListings.itemId })
    .from(ebayListings)
    .where(and(...conds))
    .orderBy(desc(ebayListings.startTime))
    .limit(Math.max(1, Math.min(500, limit)));
  return hydrateStorefrontItems(rows.map((r) => r.itemId));
}

// ─── Storefront search ────────────────────────────────────────────────────────

export type StorefrontSearchParams = {
  /** Free-text query — every word must appear in the title. */
  q?: string;
  /** Restrict to one store category (either slot). */
  categoryId?: string;
  minPrice?: number;
  maxPrice?: number;
  sort?: "newest" | "price-asc" | "price-desc";
  limit?: number;
};

export type StorefrontSearchResult = {
  items: StorefrontItem[];
  total: number;
};

/**
 * Storefront cards for the given listing ids, in the given order (site
 * search, lib/search). Same shape and sale/meta lookups as the category
 * pages; ids that aren't in stock any more are dropped.
 */
export async function hydrateStorefrontItems(itemIds: string[]): Promise<StorefrontItem[]> {
  if (!itemIds.length) return [];
  const [rows, onSale, metaByEbayId, classRows] = await Promise.all([
    db
      .select({
        itemId: ebayListings.itemId,
        title: ebayListings.title,
        price: ebayListings.price,
        imageUrl: ebayListings.primaryImageUrl,
        cat1: ebayListings.storeCategory1Id,
        cat2: ebayListings.storeCategory2Id,
        shipServices: ebayListings.shippingServices,
        stampOk: ebayListings.stampOk,
      })
      .from(ebayListings)
      .where(and(inArray(ebayListings.itemId, itemIds), gt(ebayListings.quantity, 0))),
    getOnSaleLookup(),
    getItemMetaByEbayId(),
    db
      .select({ categoryId: ebayStoreCategories.categoryId, shipClass: ebayStoreCategories.shipClass })
      .from(ebayStoreCategories),
  ]);
  const classByCat = new Map(classRows.map((c) => [c.categoryId, c.shipClass]));
  const byId = new Map(rows.map((r) => [r.itemId, r]));
  const out: StorefrontItem[] = [];
  for (const id of itemIds) {
    const r = byId.get(id);
    if (!r) continue;
    const sale =
      onSale.byListingId.get(r.itemId) ??
      (r.cat1 ? onSale.byCategoryId.get(r.cat1) : undefined) ??
      (r.cat2 ? onSale.byCategoryId.get(r.cat2) : undefined) ??
      null;
    const meta = metaByEbayId.get(r.itemId);
    const shipClass = itemShipClass(r.cat1 ? classByCat.get(r.cat1) : undefined, r.cat2 ? classByCat.get(r.cat2) : undefined, { services: r.shipServices, stampOk: r.stampOk });
    out.push({
      itemId: r.itemId,
      title: decodeEntities(r.title),
      price: r.price,
      imageUrl: r.imageUrl,
      ebayUrl: `https://www.ebay.com/itm/${r.itemId}`,
      shipClass,
      sale,
      haulSlug: meta?.haulSlug ?? null,
      marketplaceLinks: meta?.marketplaceLinks ?? [],
    });
  }
  return out;
}

/**
 * Search in-stock listings (TES segment when opts.segment === "tes").
 * Same item shape as getCategoryItems so the card components just work.
 */
export async function searchStorefrontItems(
  params: StorefrontSearchParams,
  opts: StorefrontOpts = {}
): Promise<StorefrontSearchResult> {
  const limit = Math.min(240, Math.max(1, params.limit ?? 120));
  const cats = await getStorefrontCategories(opts);
  const segmentIds = cats.map((c) => c.categoryId);
  if (opts.segment === "tes" && segmentIds.length === 0) {
    return { items: [], total: 0 };
  }

  const conds = [gt(ebayListings.quantity, 0)];
  if (opts.segment === "tes") {
    conds.push(
      or(
        inArray(ebayListings.storeCategory1Id, segmentIds),
        inArray(ebayListings.storeCategory2Id, segmentIds)
      )!
    );
  }
  if (params.categoryId) {
    conds.push(
      or(
        eq(ebayListings.storeCategory1Id, params.categoryId),
        eq(ebayListings.storeCategory2Id, params.categoryId)
      )!
    );
  }
  const words = (params.q ?? "")
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length > 0)
    .slice(0, 8);
  for (const w of words) {
    conds.push(ilike(ebayListings.title, `%${w}%`));
  }
  if (params.minPrice != null && Number.isFinite(params.minPrice)) {
    conds.push(sql`${ebayListings.price} >= ${params.minPrice}`);
  }
  if (params.maxPrice != null && Number.isFinite(params.maxPrice)) {
    conds.push(sql`${ebayListings.price} <= ${params.maxPrice}`);
  }
  const where = and(...conds);

  const orderBy =
    params.sort === "price-asc"
      ? asc(ebayListings.price)
      : params.sort === "price-desc"
        ? desc(ebayListings.price)
        : desc(ebayListings.startTime);

  const [rows, [{ total }], onSale, metaByEbayId, classRows] = await Promise.all([
    db
      .select({
        itemId: ebayListings.itemId,
        title: ebayListings.title,
        price: ebayListings.price,
        imageUrl: ebayListings.primaryImageUrl,
        cat1: ebayListings.storeCategory1Id,
        cat2: ebayListings.storeCategory2Id,
        shipServices: ebayListings.shippingServices,
        stampOk: ebayListings.stampOk,
      })
      .from(ebayListings)
      .where(where)
      .orderBy(orderBy)
      .limit(limit),
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(ebayListings)
      .where(where),
    getOnSaleLookup(),
    getItemMetaByEbayId(),
    db
      .select({
        categoryId: ebayStoreCategories.categoryId,
        shipClass: ebayStoreCategories.shipClass,
      })
      .from(ebayStoreCategories),
  ]);

  const classByCat = new Map(classRows.map((c) => [c.categoryId, c.shipClass]));

  return {
    total,
    items: rows.map((r) => {
      const sale =
        onSale.byListingId.get(r.itemId) ??
        (r.cat1 ? onSale.byCategoryId.get(r.cat1) : undefined) ??
        (r.cat2 ? onSale.byCategoryId.get(r.cat2) : undefined) ??
        null;
      const meta = metaByEbayId.get(r.itemId);
    const shipClass = itemShipClass(r.cat1 ? classByCat.get(r.cat1) : undefined, r.cat2 ? classByCat.get(r.cat2) : undefined, { services: r.shipServices, stampOk: r.stampOk });
      return {
        itemId: r.itemId,
        title: decodeEntities(r.title),
        price: r.price,
        imageUrl: r.imageUrl,
        ebayUrl: `https://www.ebay.com/itm/${r.itemId}`,
        shipClass,
        sale,
        haulSlug: meta?.haulSlug ?? null,
        marketplaceLinks: meta?.marketplaceLinks ?? [],
      };
    }),
  };
}
