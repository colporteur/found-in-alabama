// The storefronts that share this codebase and the one eBay-backed
// inventory: Found in Alabama, The Ephemeral State, Revelry & Reverence.
//
// Everything here is pure (no database, no request), so the rules can be
// tested on their own: which site a host belongs to, which sites show an
// item, and which ONE site is the item's home. The home site is the one
// other sites defer to for the canonical URL, the merchant feed, the
// invoice pitch and the coupon prefix.
//
// Revelry & Reverence went live on Dec 8 2026 (rnr.live below).
// Nothing public reads this file yet; TES still runs on lib/tes/* and
// moves onto this registry later.

export type SiteKey = "fia" | "tes" | "rnr";

export type Site = {
  key: SiteKey;
  name: string;
  /** Short form for badges, logs and admin tables. */
  short: string;
  /** Canonical origin, no trailing slash. */
  url: string;
  /** Hostnames served by this site, lowercase, no port. */
  hosts: readonly string[];
  /** Internal route prefix the middleware rewrites to ("" = app root). */
  routePrefix: string;
  email: string;
  /** Three-letter prefix on this site's invoice coupon codes. */
  couponPrefix: string;
  /** Merchant feed route for items whose home is this site. */
  feedPath: string;
  /** Asset folder under /public for logo, favicon and og image. */
  assetDir: string;
  /** False until the storefront is public. */
  live: boolean;
};

export const SITES: Record<SiteKey, Site> = {
  fia: {
    key: "fia",
    name: "Found in Alabama",
    short: "FIA",
    url: "https://www.foundinalabama.com",
    hosts: ["foundinalabama.com", "www.foundinalabama.com", "localhost"],
    routePrefix: "",
    email: "todd@foundinalabama.com",
    couponPrefix: "FIA",
    feedPath: "/api/fia/merchant-feed",
    assetDir: "",
    live: true,
  },
  tes: {
    key: "tes",
    name: "The Ephemeral State",
    short: "TES",
    url: "https://theephemeralstate.com",
    hosts: ["theephemeralstate.com", "www.theephemeralstate.com", "tes.localhost"],
    routePrefix: "/tes",
    email: "todd@theephemeralstate.com",
    couponPrefix: "TES",
    feedPath: "/api/tes/merchant-feed",
    assetDir: "/tes",
    live: true,
  },
  rnr: {
    key: "rnr",
    name: "Revelry & Reverence",
    short: "R&R",
    url: "https://revelryandreverence.com",
    hosts: [
      "revelryandreverence.com",
      "www.revelryandreverence.com",
      "revelryreverence.com",
      "www.revelryreverence.com",
      "rnr.localhost",
    ],
    routePrefix: "/rnr",
    email: "todd@revelryandreverence.com",
    couponPrefix: "REV",
    feedPath: "/api/rnr/merchant-feed",
    assetDir: "/rnr",
    // Launched Dec 8 2026. This one switch opens the store: see
    // claude/rnr-launch-prep.md in the project docs for what it turns on.
    live: true,
  },
};

export const SITE_KEYS: readonly SiteKey[] = ["fia", "tes", "rnr"];

/** The site a request host belongs to; FIA when the host is unknown. */
export function siteForHost(host: string | null | undefined): Site {
  const h = (host ?? "").toLowerCase().split(":")[0];
  for (const key of SITE_KEYS) {
    if (SITES[key].hosts.includes(h)) return SITES[key];
  }
  return SITES.fia;
}

/** The site a coupon code belongs to, from its prefix; null if none. */
export function siteForCoupon(code: string | null | undefined): Site | null {
  const c = (code ?? "").trim().toUpperCase();
  for (const key of SITE_KEYS) {
    if (c.startsWith(SITES[key].couponPrefix)) return SITES[key];
  }
  return null;
}

// ─── Category membership ─────────────────────────────────────────────────────

export type SiteCategory = {
  categoryId: string;
  parentCategoryId: string | null;
  isEphemeralState: boolean;
  isRevelryReverence: boolean;
  /** With the R&R flag: list on R&R as a link to the home site, no items. */
  rnrLinkOut?: boolean;
  /** Home override for this category and its children: fia | tes | rnr. */
  homeSite?: string | null;
};

/**
 * Every category that is flagged, or sits under a flagged ancestor.
 * The same walk TES has always used (lib/tes/selection.ts), for any flag.
 */
export function qualifyingSet<C extends { categoryId: string; parentCategoryId: string | null }>(
  cats: C[],
  isFlagged: (c: C) => boolean
): Set<string> {
  const parentOf = new Map(cats.map((c) => [c.categoryId, c.parentCategoryId]));
  const flagged = new Set(cats.filter(isFlagged).map((c) => c.categoryId));
  const out = new Set<string>();
  for (const c of cats) {
    let cur: string | null = c.categoryId;
    let hops = 0;
    while (cur != null && hops < 20) {
      if (flagged.has(cur)) {
        out.add(c.categoryId);
        break;
      }
      cur = parentOf.get(cur) ?? null;
      hops++;
    }
  }
  return out;
}

export type SiteSets = {
  tes: Set<string>;
  /** Categories whose items are in R&R. */
  rnr: Set<string>;
  /** Categories R&R lists as a link to their home site, without the items. */
  rnrLinks: Set<string>;
  /** Home override by category, already inherited down the tree. */
  home: Map<string, SiteKey>;
};

/** The nearest category at or above `id` that passes the test. */
function nearest<C extends { categoryId: string; parentCategoryId: string | null }>(
  byId: Map<string, C>,
  id: string,
  test: (c: C) => boolean
): C | null {
  let cur: string | null = id;
  let hops = 0;
  while (cur != null && hops < 20) {
    const c = byId.get(cur);
    if (!c) return null;
    if (test(c)) return c;
    cur = c.parentCategoryId;
    hops++;
  }
  return null;
}

const isSiteKey = (v: unknown): v is SiteKey => v === "fia" || v === "tes" || v === "rnr";

export function siteSets(cats: SiteCategory[]): SiteSets {
  const byId = new Map(cats.map((c) => [c.categoryId, c]));
  const rnr = new Set<string>();
  const rnrLinks = new Set<string>();
  const home = new Map<string, SiteKey>();
  for (const c of cats) {
    // The nearest R&R-flagged category decides: items, or link only. So a
    // link-only child under a flagged parent is carved out, and a flagged
    // child under a link-only parent is carried back in.
    const flag = nearest(byId, c.categoryId, (x) => x.isRevelryReverence);
    if (flag) (flag.rnrLinkOut ? rnrLinks : rnr).add(c.categoryId);
    const over = nearest(byId, c.categoryId, (x) => isSiteKey(x.homeSite));
    if (over && isSiteKey(over.homeSite)) home.set(c.categoryId, over.homeSite);
  }
  return { tes: qualifyingSet(cats, (c) => c.isEphemeralState), rnr, rnrLinks, home };
}

// ─── Where an item shows, and where it lives ─────────────────────────────────

export type SiteItem = {
  /** The item's eBay store category ids (one or two). */
  cats: Array<string | null | undefined>;
  /** registry_items.is_religious: true, false, or null (nobody has looked). */
  religious?: boolean | null;
};

export type Placement = {
  /** Sites that show the item, in SITE_KEYS order. FIA shows everything. */
  shownOn: SiteKey[];
  /** The one site the others defer to. */
  home: SiteKey;
  /** In Revelry & Reverence only because of the per-item religious flag. */
  rnrByFlagOnly: boolean;
};

/**
 * The home-site rule (approved Dec 7 2026):
 *
 * - Found in Alabama is the whole store, so it shows every item.
 * - The Ephemeral State shows items in its categories; Revelry & Reverence
 *   shows items in its categories, plus any item flagged religious.
 * - Home: paper stays with The Ephemeral State, so an item in a TES
 *   category lives there even when R&R shows it too (sheet music, church
 *   ephemera). Otherwise an item in an R&R category lives at R&R (records,
 *   CDs, movies, religion books; an Alabama gospel LP still shows on FIA).
 *   Everything else lives at FIA, including a religious-flagged item whose
 *   category belongs to no specialty store (the Noah's Ark cookie jar).
 *
 * A category can name its home outright (ebay_store_categories.home_site,
 * inherited by its children): religion books sit under Books & Magazines,
 * which is a TES category, but live at R&R. The override only applies when
 * that site actually shows the item.
 *
 * A category R&R lists as a link only (rnr_link_out) does not put its items
 * in R&R: religious postcards stay a TES shelf that R&R points to.
 */
export function placeItem(item: SiteItem, sets: SiteSets): Placement {
  const cats = item.cats.filter((c): c is string => !!c);
  const inTes = cats.some((c) => sets.tes.has(c));
  const inRnrCat = cats.some((c) => sets.rnr.has(c));
  const inRnr = inRnrCat || item.religious === true;

  const shownOn: SiteKey[] = ["fia"];
  if (inTes) shownOn.push("tes");
  if (inRnr) shownOn.push("rnr");

  let home: SiteKey = inTes ? "tes" : inRnrCat ? "rnr" : "fia";
  for (const c of cats) {
    const o = sets.home.get(c);
    if (o && shownOn.includes(o)) {
      home = o;
      break;
    }
  }
  return { shownOn, home, rnrByFlagOnly: inRnr && !inRnrCat };
}
