// The shelf an item sits on in one store: the "More in Railroads" link on its
// page, for shoppers who didn't come from a category (Google, a shared link).
import { eq } from "drizzle-orm";
import { unstable_cache } from "next/cache";
import { db } from "@/db";
import { ebayListings } from "@/db/schema";
import { getStorefrontCategories } from "@/lib/ebay/storefront";
import { rnrPrefix } from "@/lib/rnr/host";
import { getRnrShelves } from "@/lib/rnr/storefront";
import type { SiteKey } from "@/lib/sites";

export type ShelfLink = { href: string; name: string };

// Building the list counts every listing, so it is kept for ten minutes
// rather than done for each product page.
const shelves = unstable_cache(
  async (site: SiteKey): Promise<Record<string, ShelfLink>> => {
    const out: Record<string, ShelfLink> = {};
    if (site === "rnr") {
      for (const s of await getRnrShelves()) {
        if (s.linkOnly) continue;
        for (const id of s.categoryIds) out[id] = { href: `${rnrPrefix()}/shop/${s.slug}`, name: s.name };
        for (const c of s.children) out[c.categoryId] = { href: `${rnrPrefix()}/shop/${c.slug}`, name: c.name };
      }
    } else {
      for (const c of await getStorefrontCategories({ segment: site })) {
        if (!c.isNewArrivals) out[c.categoryId] = { href: `/shop/${c.slug}`, name: c.name };
      }
    }
    return out;
  },
  ["item-shelves"],
  { revalidate: 600 }
);

export async function itemShelf(itemId: string, site: SiteKey): Promise<ShelfLink | null> {
  try {
    const [[row], map] = await Promise.all([
      db.select({ c1: ebayListings.storeCategory1Id, c2: ebayListings.storeCategory2Id }).from(ebayListings).where(eq(ebayListings.itemId, itemId)).limit(1),
      shelves(site),
    ]);
    return (row?.c1 && map[row.c1]) || (row?.c2 && map[row.c2]) || null;
  } catch (err) {
    console.warn("[item-shelf]", err instanceof Error ? err.message : err);
    return null;
  }
}
