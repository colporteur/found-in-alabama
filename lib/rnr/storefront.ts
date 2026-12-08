// Revelry & Reverence storefront data (Stage 2, slice 1): the shelves and
// what is on them. A shelf is one R&R-flagged store category with
// everything under it. Built on the same eBay mirror as the other sites.

import { sql } from "drizzle-orm";
import { db } from "@/db";
import { ebayStoreCategories } from "@/db/schema";
import {
  getStorefrontCategories,
  hydrateStorefrontItems,
  slugifyCategory,
  type StorefrontCategory,
  type StorefrontItem,
} from "@/lib/ebay/storefront";
import { placeItem, siteSets, SITES, type Placement, type SiteCategory, type SiteKey, type SiteSets } from "@/lib/sites";

/** How R&R names a shelf when the eBay category name is not the one to show. */
const DISPLAY_NAME: Record<string, string> = {
  "Vinyl / Records": "Records",
  DVDs: "Movies",
  Religion: "Religion Books",
  Religious: "Religious Postcards",
  "Religious Items": "Religious Tchotchkes",
};

export type RnrShelfChild = {
  categoryId: string;
  name: string;
  slug: string;
  count: number;
};

export type RnrShelf = {
  categoryId: string;
  name: string;
  slug: string;
  /** In-stock items on the shelf (each counted once). */
  count: number;
  imageUrl: string | null;
  /** Every category id on the shelf: the flagged one and all beneath it. */
  categoryIds: string[];
  children: RnrShelfChild[];
  /** Where the shelf's items live. */
  home: SiteKey;
  /** Listed here, stocked on the home site: `href` leaves R&R. */
  linkOnly: boolean;
  /** For link-only shelves: the shelf's page on its home site. */
  href: string | null;
};

type ListingRow = { c1: string | null; c2: string | null; img: string | null; t: string | null };

const decode = (s: string) =>
  s.replace(/&amp;/g, "&").replace(/&#0?39;|&apos;/g, "'").replace(/&quot;/g, '"').trim();

export async function getRnrShelves(): Promise<RnrShelf[]> {
  const [cats, listingRes] = await Promise.all([
    db.select().from(ebayStoreCategories),
    db.execute(sql`
      SELECT store_category_1_id AS c1, store_category_2_id AS c2,
             primary_image_url AS img, start_time::text AS t
      FROM ebay_listings WHERE quantity > 0`),
  ]);
  const listings = (listingRes as unknown as { rows?: ListingRow[] }).rows ?? [];

  const siteCats: SiteCategory[] = cats.map((c) => ({
    categoryId: c.categoryId,
    parentCategoryId: c.parentCategoryId,
    isEphemeralState: c.isEphemeralState,
    isRevelryReverence: c.isRevelryReverence,
    rnrLinkOut: c.rnrLinkOut,
    homeSite: c.homeSite,
  }));
  const sets = siteSets(siteCats);
  const byId = new Map(cats.map((c) => [c.categoryId, c]));

  // The shelf a category sits on: the nearest flagged category at or above it.
  const shelfOf = (id: string): string | null => {
    let cur: string | null = id;
    let hops = 0;
    while (cur != null && hops < 20) {
      const c = byId.get(cur);
      if (!c) return null;
      if (c.isRevelryReverence) return cur;
      cur = c.parentCategoryId;
      hops++;
    }
    return null;
  };

  const shelfCount = new Map<string, number>();
  const catCount = new Map<string, number>();
  const shelfImage = new Map<string, { t: string; url: string }>();
  for (const l of listings) {
    const ids = [l.c1, l.c2].filter((c): c is string => !!c);
    const shelves = new Set<string>();
    for (const id of new Set(ids)) {
      catCount.set(id, (catCount.get(id) ?? 0) + 1);
      const s = shelfOf(id);
      if (s) shelves.add(s);
    }
    for (const s of shelves) {
      shelfCount.set(s, (shelfCount.get(s) ?? 0) + 1);
      if (l.img) {
        const cur = shelfImage.get(s);
        const t = l.t ?? "";
        if (!cur || t > cur.t) shelfImage.set(s, { t, url: l.img });
      }
    }
  }

  // Link-only shelves go to their page on the home site, which uses that
  // site's own slugs.
  const needsTes = cats.some((c) => c.isRevelryReverence && sets.rnrLinks.has(c.categoryId));
  const [tesCats, fiaCats] = needsTes
    ? await Promise.all([getStorefrontCategories({ segment: "tes" }), getStorefrontCategories({ segment: "fia" })])
    : [[] as StorefrontCategory[], [] as StorefrontCategory[]];

  const usedSlugs = new Set<string>();
  const uniqueSlug = (name: string, id: string): string => {
    let slug = slugifyCategory(name) || id;
    if (usedSlugs.has(slug)) slug = `${slug}-${id}`;
    usedSlugs.add(slug);
    return slug;
  };
  const nameOf = (id: string): string => {
    const raw = decode(byId.get(id)?.name ?? "");
    return DISPLAY_NAME[raw] ?? raw;
  };

  const flagged = cats.filter((c) => c.isRevelryReverence);
  // Shelf slugs first, so a shelf never loses its clean slug to a child.
  const shelfSlug = new Map(flagged.map((c) => [c.categoryId, uniqueSlug(nameOf(c.categoryId), c.categoryId)]));

  const shelves: RnrShelf[] = flagged.map((c) => {
    const categoryIds = cats.filter((x) => shelfOf(x.categoryId) === c.categoryId).map((x) => x.categoryId);
    const linkOnly = sets.rnrLinks.has(c.categoryId);
    const home = placeItem({ cats: [c.categoryId] }, sets).home;
    let href: string | null = null;
    if (linkOnly) {
      const there = (home === "tes" ? tesCats : fiaCats).find((x) => x.categoryId === c.categoryId);
      href = there ? `${SITES[home].url}/shop/${there.slug}` : SITES[home].url;
    }
    const children: RnrShelfChild[] = linkOnly
      ? []
      : categoryIds
          .filter((id) => id !== c.categoryId && (catCount.get(id) ?? 0) > 0)
          .map((id) => ({ categoryId: id, name: nameOf(id), slug: uniqueSlug(nameOf(id), id), count: catCount.get(id) ?? 0 }))
          .sort((a, b) => a.name.localeCompare(b.name));
    return {
      categoryId: c.categoryId,
      name: nameOf(c.categoryId),
      slug: shelfSlug.get(c.categoryId)!,
      count: shelfCount.get(c.categoryId) ?? 0,
      imageUrl: shelfImage.get(c.categoryId)?.url ?? null,
      categoryIds,
      children,
      home,
      linkOnly,
      href,
    };
  });

  // Stocked shelves first, biggest first; empty shelves are left out until
  // something is on them.
  return shelves.filter((s) => s.count > 0).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

export type ResolvedShelf = {
  shelf: RnrShelf;
  /** Set when the slug names one subcategory of the shelf. */
  child: RnrShelfChild | null;
  /** What to hand lib/ebay/storefront's getCategoryItems. */
  category: StorefrontCategory;
};

/** A shelf, or one subcategory of a shelf, by URL slug. */
export async function resolveRnrShelf(slug: string): Promise<ResolvedShelf | null> {
  const shelves = await getRnrShelves();
  for (const shelf of shelves) {
    const child = shelf.slug === slug ? null : shelf.children.find((c) => c.slug === slug) ?? null;
    if (shelf.slug !== slug && !child) continue;
    const category: StorefrontCategory = {
      categoryId: child ? child.categoryId : shelf.categoryId,
      categoryIds: child ? undefined : shelf.categoryIds,
      name: child ? child.name : shelf.name,
      slug,
      count: child ? child.count : shelf.count,
      isNewArrivals: false,
      parentCategoryId: child ? shelf.categoryId : null,
      onSaleCount: 0,
      wholeCategoryOnSale: false,
      imageUrl: shelf.imageUrl,
      isState: false,
      parentName: child ? shelf.name : null,
    };
    return { shelf, child, category };
  }
  return null;
}

/** The category sets that decide which store shows and houses an item. */
async function loadSiteSets(): Promise<SiteSets> {
  const cats = await db.select().from(ebayStoreCategories);
  return siteSets(
    cats.map((c) => ({
      categoryId: c.categoryId,
      parentCategoryId: c.parentCategoryId,
      isEphemeralState: c.isEphemeralState,
      isRevelryReverence: c.isRevelryReverence,
      rnrLinkOut: c.rnrLinkOut,
      homeSite: c.homeSite,
    }))
  );
}

/** Every in-stock listing whose home site is Revelry & Reverence (the
 *  ones its sitemap lists; a sheet-music page shown here lives at TES). */
export async function listRnrHomeItemIds(): Promise<string[]> {
  const [sets, res] = await Promise.all([
    loadSiteSets(),
    db.execute(sql`
      SELECT e.item_id AS id, e.store_category_1_id AS c1, e.store_category_2_id AS c2, r.is_religious AS religious
      FROM ebay_listings e
      LEFT JOIN registry_items r ON r.primary_ebay_item_id = e.item_id
      WHERE e.quantity > 0`),
  ]);
  const rows =
    (res as unknown as { rows?: Array<{ id: string; c1: string | null; c2: string | null; religious: boolean | null }> }).rows ?? [];
  const ids = new Set<string>();
  for (const r of rows) {
    const p = placeItem({ cats: [r.c1, r.c2], religious: r.religious }, sets);
    if (p.home === "rnr" && p.shownOn.includes("rnr")) ids.add(String(r.id));
  }
  return [...ids];
}

/** Every in-stock listing shown in the R&R store, whatever its home. */
export async function listRnrItemIds(): Promise<string[]> {
  const [sets, res] = await Promise.all([
    loadSiteSets(),
    db.execute(sql`
      SELECT e.item_id AS id, e.store_category_1_id AS c1, e.store_category_2_id AS c2, r.is_religious AS religious
      FROM ebay_listings e
      LEFT JOIN registry_items r ON r.primary_ebay_item_id = e.item_id
      WHERE e.quantity > 0`),
  ]);
  const rows =
    (res as unknown as { rows?: Array<{ id: string; c1: string | null; c2: string | null; religious: boolean | null }> }).rows ?? [];
  const ids = new Set<string>();
  for (const r of rows) {
    if (placeItem({ cats: [r.c1, r.c2], religious: r.religious }, sets).shownOn.includes("rnr")) ids.add(String(r.id));
  }
  return [...ids];
}

/** Is this listing part of the R&R store (by category or by its own flag)? */
export async function isRnrItem(itemId: string): Promise<boolean> {
  return (await itemPlacement(itemId))?.shownOn.includes("rnr") ?? false;
}

/** Which stores show this listing, and which one is its home. */
export async function itemPlacement(itemId: string): Promise<Placement | null> {
  if (!/^\d{6,20}$/.test(itemId)) return null;
  const [sets, res] = await Promise.all([
    loadSiteSets(),
    db.execute(sql`
      SELECT e.store_category_1_id AS c1, e.store_category_2_id AS c2, r.is_religious AS religious
      FROM ebay_listings e
      LEFT JOIN registry_items r ON r.primary_ebay_item_id = e.item_id
      WHERE e.item_id = ${itemId} LIMIT 1`),
  ]);
  const row = ((res as unknown as { rows?: Array<{ c1: string | null; c2: string | null; religious: boolean | null }> }).rows ?? [])[0];
  if (!row) return null;
  return placeItem({ cats: [row.c1, row.c2], religious: row.religious }, sets);
}

export type RnrSearchResult = { items: StorefrontItem[]; total: number };

/**
 * Search the R&R store by title: every word must appear, newest first.
 * Plain and exact. The typo-tolerant engine behind the other two sites'
 * search (lib/search) knows only "fia" and "tes"; moving R&R onto it is
 * later work.
 */
export async function searchRnrItems(q: string, limit = 120): Promise<RnrSearchResult> {
  const words = q
    .toLowerCase()
    .split(/\s+/)
    .map((w) => w.replace(/[%_\\]/g, "").trim())
    .filter((w) => w.length > 0)
    .slice(0, 8);
  if (words.length === 0) return { items: [], total: 0 };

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
  const ids = [...sets.rnr];
  const inCats =
    ids.length > 0
      ? sql`(e.store_category_1_id IN (${sql.join(ids.map((i) => sql`${i}`), sql`, `)}) OR e.store_category_2_id IN (${sql.join(ids.map((i) => sql`${i}`), sql`, `)}))`
      : sql`false`;
  const matches = sql.join(
    words.map((w) => sql`e.title ILIKE ${`%${w}%`}`),
    sql` AND `
  );
  const res = await db.execute(sql`
    SELECT e.item_id, count(*) OVER ()::int AS total
    FROM ebay_listings e
    LEFT JOIN registry_items r ON r.primary_ebay_item_id = e.item_id
    WHERE e.quantity > 0
      AND (${inCats} OR r.is_religious IS TRUE)
      AND ${matches}
    ORDER BY e.start_time DESC NULLS LAST
    LIMIT ${limit}`);
  const rows = (res as unknown as { rows?: Array<{ item_id: string; total: number }> }).rows ?? [];
  if (rows.length === 0) return { items: [], total: 0 };
  const order = new Map(rows.map((r, i) => [r.item_id, i]));
  const items = (await hydrateStorefrontItems(rows.map((r) => r.item_id))).sort(
    (a, b) => (order.get(a.itemId) ?? 0) - (order.get(b.itemId) ?? 0)
  );
  return { items, total: Number(rows[0].total) };
}
