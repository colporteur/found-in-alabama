// The storefronts that share this codebase and the one eBay-backed
// inventory: Found in Alabama, The Ephemeral State, Revelry & Reverence.
//
// Everything here is pure (no database, no request), so the rules can be
// tested on their own: which site a host belongs to, which sites show an
// item, and which ONE site is the item's home. The home site is the one
// other sites defer to for the canonical URL, the merchant feed, the
// invoice pitch and the coupon prefix.
//
// Stage 1 (Dec 2026): Revelry & Reverence is registered but not live.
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
    live: false,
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

export type SiteSets = { tes: Set<string>; rnr: Set<string> };

export function siteSets(cats: SiteCategory[]): SiteSets {
  return {
    tes: qualifyingSet(cats, (c) => c.isEphemeralState),
    rnr: qualifyingSet(cats, (c) => c.isRevelryReverence),
  };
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
 * `homeOverride` lets a single category name its home outright, for the
 * day one category needs to break the paper-first order.
 */
export function placeItem(
  item: SiteItem,
  sets: SiteSets,
  homeOverride?: ReadonlyMap<string, SiteKey>
): Placement {
  const cats = item.cats.filter((c): c is string => !!c);
  const inTes = cats.some((c) => sets.tes.has(c));
  const inRnrCat = cats.some((c) => sets.rnr.has(c));
  const inRnr = inRnrCat || item.religious === true;

  const shownOn: SiteKey[] = ["fia"];
  if (inTes) shownOn.push("tes");
  if (inRnr) shownOn.push("rnr");

  let home: SiteKey = inTes ? "tes" : inRnrCat ? "rnr" : "fia";
  if (homeOverride) {
    for (const c of cats) {
      const o = homeOverride.get(c);
      if (o && shownOn.includes(o)) {
        home = o;
        break;
      }
    }
  }
  return { shownOn, home, rnrByFlagOnly: inRnr && !inRnrCat };
}
