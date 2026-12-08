// Which URL a product page names as its canonical one (Stage 5).
//
// The same listing can have a page on two or three of the stores. Each
// store's page has always named itself. Revelry & Reverence changes that
// in one direction only, and only once it is live (SITES.rnr.live):
//  - a page on R&R for an item that lives elsewhere (sheet music, whose
//    home is The Ephemeral State) points to that home store;
//  - a page on Found in Alabama or The Ephemeral State for an item whose
//    home is R&R (a gospel LP, a hymnal, a religion book) points to R&R.
// Everything else keeps its own URL, so nothing changes before launch.

import { SITES, type Placement, type SiteKey } from "@/lib/sites";

/** Pure rule, for tests. Returns a path (this store) or a full URL. */
export function canonicalFor(itemId: string, here: SiteKey, placement: Placement | null, rnrLive: boolean): string {
  const own = `/item/${itemId}`;
  if (!placement) return own;
  if (here === "rnr") {
    return placement.home === "rnr" ? own : `${SITES[placement.home].url}/item/${itemId}`;
  }
  return rnrLive && placement.home === "rnr" ? `${SITES.rnr.url}/item/${itemId}` : own;
}

/** The canonical URL for an item page on `here`. Never throws. */
export async function itemCanonical(itemId: string, here: SiteKey): Promise<string> {
  // Before launch the two older stores skip the lookup altogether.
  if (here !== "rnr" && !SITES.rnr.live) return `/item/${itemId}`;
  try {
    const { itemPlacement } = await import("@/lib/rnr/storefront");
    return canonicalFor(itemId, here, await itemPlacement(itemId), SITES.rnr.live);
  } catch (err) {
    console.error("[canonical] placement lookup failed", err);
    return `/item/${itemId}`;
  }
}
