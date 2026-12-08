// Revelry & Reverence, Stage 1: the shadow preview. Reads the category
// flags and the per-item religious flag and works out what the store
// WOULD contain. Admin only; nothing public reads this.

import { sql } from "drizzle-orm";
import { db } from "@/db";
import { ebayStoreCategories } from "@/db/schema";
import { placeItem, siteSets, SITES, type SiteCategory, type SiteKey } from "@/lib/sites";
import { proposedSection, religiousCue, SECTION_NAMES, type ProposedSection } from "./religious";

export type PreviewItem = {
  itemId: string;
  title: string;
  price: string | null;
  imageUrl: string | null;
  /** Names of the item's store categories, " / " joined. */
  categories: string;
  /** Why it was suggested (religious cue), when it was. */
  cue: string | null;
};

export type PreviewShelf = {
  categoryId: string;
  /** "Parent › Child" for a flagged subcategory. */
  name: string;
  count: number;
  /** Where this shelf's items live. */
  home: SiteKey;
  /** Listed on R&R as a link to the home site; its items are not in R&R. */
  linkOnly: boolean;
};

export type PreviewSection = {
  key: ProposedSection;
  name: string;
  count: number;
  /** The eBay store category for this section, once it exists. */
  categoryId: string | null;
  /** Listings whose title suggests the section and are not in it yet. */
  toMove: number;
  /** Already in the section's category. */
  alreadyIn: number;
  /** Where the ones still to move sit today. */
  from: Array<{ name: string; count: number }>;
  items: PreviewItem[];
};

export type RnrPreview = {
  storeTotal: number;
  flaggedCategories: number;
  totals: {
    inStore: number;
    homeRnr: number;
    homeTes: number;
    homeFia: number;
    byFlagOnly: number;
  };
  shelves: PreviewShelf[];
  /** Flagged religious, category not in the store. */
  flagged: PreviewItem[];
  /** Suggested for the religious flag; nobody has decided yet. */
  candidates: PreviewItem[];
  candidatesTotal: number;
  declined: number;
  /** In-stock listings with no registry record (cannot be flagged yet). */
  unregistered: number;
  sections: PreviewSection[];
};

const CANDIDATE_LIMIT = 300;
const SECTION_ITEM_LIMIT = 300;

type Row = {
  item_id: string;
  title: string;
  price: string | null;
  img: string | null;
  c1: string | null;
  c2: string | null;
  religious: boolean | null;
  registered: boolean;
};

export const siteShort = (k: SiteKey): string => SITES[k].short;

export async function getRnrPreview(): Promise<RnrPreview> {
  const cats = await db.select().from(ebayStoreCategories);
  const rows =
    ((await db.execute(sql`
      SELECT e.item_id, e.title, e.price::text AS price, e.primary_image_url AS img,
             e.store_category_1_id AS c1, e.store_category_2_id AS c2,
             r.is_religious AS religious, (r.id IS NOT NULL) AS registered
      FROM ebay_listings e
      LEFT JOIN registry_items r ON r.primary_ebay_item_id = e.item_id
      WHERE e.quantity > 0
      ORDER BY e.start_time DESC NULLS LAST`)) as { rows?: Row[] }).rows ?? [];

  const siteCats: SiteCategory[] = cats.map((c) => ({
    categoryId: c.categoryId,
    parentCategoryId: c.parentCategoryId,
    isEphemeralState: c.isEphemeralState,
    isRevelryReverence: c.isRevelryReverence,
    rnrLinkOut: c.rnrLinkOut,
    homeSite: c.homeSite,
  }));
  const sets = siteSets(siteCats);
  const nameOf = new Map(cats.map((c) => [c.categoryId, decode(c.name)]));
  const parentOf = new Map(cats.map((c) => [c.categoryId, c.parentCategoryId]));
  const catNames = (r: Row) =>
    [r.c1, r.c2]
      .filter((c): c is string => !!c)
      .map((c) => nameOf.get(c) ?? `#${c}`)
      .join(" / ") || "(no category)";
  const toItem = (r: Row, cue: string | null = null): PreviewItem => ({
    itemId: r.item_id,
    title: decode(r.title),
    price: r.price,
    imageUrl: r.img,
    categories: catNames(r),
    cue,
  });

  // Shelves: one per flagged category. An item counts on the nearest
  // flagged category above it, so a flagged child under a flagged parent
  // gets its own row and is not counted twice.
  const flaggedCats = cats.filter((c) => c.isRevelryReverence);
  const flaggedIds = new Set(flaggedCats.map((c) => c.categoryId));
  const shelfOf = (catId: string): string | null => {
    let cur: string | null = catId;
    let hops = 0;
    while (cur != null && hops < 20) {
      if (flaggedIds.has(cur)) return cur;
      cur = parentOf.get(cur) ?? null;
      hops++;
    }
    return null;
  };
  const shelfCount = new Map<string, number>();

  const totals = { inStore: 0, homeRnr: 0, homeTes: 0, homeFia: 0, byFlagOnly: 0 };
  const flagged: PreviewItem[] = [];
  const candidates: PreviewItem[] = [];
  let candidatesTotal = 0;
  let declined = 0;
  let unregistered = 0;
  const sectionItems = new Map<ProposedSection, Row[]>();

  for (const r of rows) {
    if (!r.registered) unregistered++;
    const place = placeItem({ cats: [r.c1, r.c2], religious: r.religious }, sets);
    const inRnr = place.shownOn.includes("rnr");
    // Count once per shelf, even when both categories sit on it. Link-only
    // shelves are counted too, though their items are not in the store.
    const shelves = new Set(
      [r.c1, r.c2].filter((c): c is string => !!c).map(shelfOf).filter((s): s is string => !!s)
    );
    for (const s of shelves) shelfCount.set(s, (shelfCount.get(s) ?? 0) + 1);
    if (inRnr) {
      totals.inStore++;
      if (place.home === "rnr") totals.homeRnr++;
      else if (place.home === "tes") totals.homeTes++;
      else totals.homeFia++;
      if (place.rnrByFlagOnly) {
        totals.byFlagOnly++;
        flagged.push(toItem(r));
      }
    } else if (r.religious === false) {
      declined++;
    } else {
      const cue = religiousCue(r.title);
      if (cue) {
        candidatesTotal++;
        if (candidates.length < CANDIDATE_LIMIT) candidates.push(toItem(r, cue));
      }
    }
    const sec = proposedSection(r.title);
    if (sec) {
      const arr = sectionItems.get(sec) ?? [];
      arr.push(r);
      sectionItems.set(sec, arr);
    }
  }

  const shelves: PreviewShelf[] = flaggedCats
    .map((c) => {
      const parent = c.parentCategoryId ? nameOf.get(c.parentCategoryId) : null;
      return {
        categoryId: c.categoryId,
        name: parent ? `${parent} › ${decode(c.name)}` : decode(c.name),
        count: shelfCount.get(c.categoryId) ?? 0,
        home: placeItem({ cats: [c.categoryId] }, sets).home,
        linkOnly: sets.rnrLinks.has(c.categoryId),
      };
    })
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

  const sections: PreviewSection[] = (Object.keys(SECTION_NAMES) as ProposedSection[]).map((key) => {
    const all = sectionItems.get(key) ?? [];
    const categoryId = cats.find((c) => decode(c.name).trim() === SECTION_NAMES[key])?.categoryId ?? null;
    const items = all.filter((r) => !categoryId || (r.c1 !== categoryId && r.c2 !== categoryId));
    const from = new Map<string, number>();
    for (const r of items) {
      const n = catNames(r);
      from.set(n, (from.get(n) ?? 0) + 1);
    }
    return {
      key,
      name: SECTION_NAMES[key],
      count: all.length,
      categoryId,
      toMove: items.length,
      alreadyIn: all.length - items.length,
      from: [...from.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count),
      items: items.slice(0, SECTION_ITEM_LIMIT).map((r) => toItem(r)),
    };
  });

  return {
    storeTotal: rows.length,
    flaggedCategories: flaggedCats.length,
    totals,
    shelves,
    flagged,
    candidates,
    candidatesTotal,
    declined,
    unregistered,
    sections,
  };
}

function decode(s: string): string {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}
