// Pure pieces of the eBay second invoice label (no database), so they can
// be unit-tested. See invoice-page2.ts.

export type Page2Item = { /** eBay item number. */ id?: string; title: string; price: string | null; img: string | null };

/** Pure: a category and everything under it. */
export function withDescendants(cats: { categoryId: string; parentCategoryId: string | null }[], root: string): string[] {
  const kids = new Map<string, string[]>();
  for (const c of cats) {
    if (!c.parentCategoryId) continue;
    const list = kids.get(c.parentCategoryId) ?? [];
    list.push(c.categoryId);
    kids.set(c.parentCategoryId, list);
  }
  const out: string[] = [];
  const seen = new Set<string>();
  const stack = [root];
  while (stack.length && out.length < 2000) {
    const id = stack.pop()!;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(id);
    for (const k of kids.get(id) ?? []) stack.push(k);
  }
  return out;
}

const norm = (t: string) => t.toLowerCase().replace(/&amp;/g, "&").replace(/[^a-z0-9]+/g, " ").trim();
const tidy = (t: string) => t.replace(/&amp;/g, "&").replace(/&apos;|&#39;/g, "'").replace(/&quot;/g, '"').trim();

/**
 * Pure: the first `limit` candidates that are not what the buyer just
 * bought and not near-copies of one another (same first six words).
 */
export function choosePicks(cands: Page2Item[], boughtTitles: string[], limit: number): Page2Item[] {
  const bought = new Set(boughtTitles.map(norm));
  const heads = new Set<string>();
  const out: Page2Item[] = [];
  for (const c of cands) {
    const n = norm(c.title);
    if (!n || bought.has(n)) continue;
    const head = n.split(" ").slice(0, 6).join(" ");
    if (heads.has(head)) continue;
    heads.add(head);
    out.push({ ...c, title: tidy(c.title) });
    if (out.length >= limit) break;
  }
  return out;
}

/** Pure: the middle unit price of what the buyer bought (null if unknown). */
export function typicalPrice(prices: Array<number | null | undefined>): number | null {
  const ps = prices.filter((p): p is number => typeof p === "number" && isFinite(p) && p > 0).sort((a, b) => a - b);
  if (!ps.length) return null;
  const mid = Math.floor(ps.length / 2);
  return ps.length % 2 ? ps[mid] : Math.round(((ps[mid - 1] + ps[mid]) / 2) * 100) / 100;
}

/** An item counts as "about the same price" from half to double the target. */
export const PRICE_BAND = { low: 0.5, high: 2 };

/**
 * Pure: put candidates in order for a buyer who paid about `target`:
 * items from half to double that price first, closest first; the rest
 * after, closest first. The order they came in breaks ties (the caller
 * lists Just in first). No target: unchanged.
 */
export function nearPrice<T extends { price: string | null }>(cands: T[], target: number | null): T[] {
  if (!target || target <= 0) return cands;
  const score = (c: T) => {
    const p = Number(c.price);
    if (!c.price || !isFinite(p) || p <= 0) return { band: 1, gap: Infinity };
    const r = p / target;
    return { band: r >= PRICE_BAND.low && r <= PRICE_BAND.high ? 0 : 1, gap: Math.abs(Math.log(r)) };
  };
  return cands
    .map((c, i) => ({ c, i, s: score(c) }))
    .sort((a, b) => a.s.band - b.s.band || a.s.gap - b.s.gap || a.i - b.i)
    .map((x) => x.c);
}

// ─── the pitch per marketplace ──────────────────────────────────────────────

/**
 * What the second label asks a buyer to do on the marketplace they bought
 * from: the nearest thing there to saving a seller on eBay. Researched
 * Dec 19, 2026 from each marketplace's own help pages where they say it:
 *   - eBay: Save seller (the heart) follows the store and its newsletter.
 *   - Depop: Follow; a shop's new listings go to its followers.
 *   - Poshmark: Follow the closet. Its feed now opens on "For You", so a
 *     follow shows less than it did; a Like is what lets a seller send a
 *     private offer, so the label asks for both.
 *   - Mercari: Follow on the profile keeps the shop in the buyer's Following
 *     list; a Like on an item is what brings price-drop notices.
 *   - Whatnot: Follow; followers are told when the seller goes live.
 *   - HipPostcard: "Favorite this Seller" on the store page; the site then
 *     emails that seller's new listings.
 * Todd's own sites get no second label.
 */
export type VenuePitch = {
  /** "eBay" */
  name: string;
  /** Box heading. */
  head: string;
  /** What to do once the QR code (or a search) has them on our page. */
  how: string;
  /** Used instead of `how` when there is no QR code to scan. */
  howNoQr: string;
  why: string;
  /** "our eBay store", for "Find these in …". */
  place: string;
  /** Where the QR code leads; null = no code. */
  url: string | null;
};

export function venuePitch(venue: string, ebayStoreUrl: string): VenuePitch | null {
  switch (venue) {
    case "ebay":
      return {
        name: "eBay",
        head: "Save us as a seller on eBay",
        how: "Scan to open the Alabama Collects store on eBay, then tap the ♡ by our name.",
        howNoQr: "Open the Alabama Collects store on eBay, then tap the ♡ by our name.",
        why: "You'll see each new haul first and get our newsletter about twice a month.",
        place: "our eBay store",
        url: ebayStoreUrl,
      };
    case "depop":
      return {
        name: "Depop",
        head: "Follow our shop on Depop",
        how: "Scan to open @colporteurbooks on Depop, then tap Follow.",
        howNoQr: "Open @colporteurbooks on Depop, then tap Follow.",
        why: "Our newest listings will show up for you first.",
        place: "our Depop shop",
        url: "https://www.depop.com/colporteurbooks",
      };
    case "poshmark":
      return {
        name: "Poshmark",
        head: "Follow our closet on Poshmark",
        how: "Scan to open @colporteurbooks on Poshmark, then tap Follow.",
        howNoQr: "Open @colporteurbooks on Poshmark, then tap Follow.",
        why: "Like anything that catches your eye, too: a like lets us send you an offer.",
        place: "our Poshmark closet",
        url: "https://poshmark.com/closet/colporteurbooks",
      };
    case "mercari":
      return {
        name: "Mercari",
        head: "Follow us on Mercari",
        how: "Scan to open @colporteur on Mercari, then tap Follow.",
        howNoQr: "Open @colporteur on Mercari, then tap Follow.",
        why: "We'll stay in your Following list, and a like on any item tells you when its price drops.",
        place: "our Mercari shop",
        url: "https://www.mercari.com/u/colporteur",
      };
    case "whatnot":
      return {
        name: "Whatnot",
        head: "Follow us on Whatnot",
        how: "Scan to open @alabamacollects on Whatnot, then tap Follow.",
        howNoQr: "Open @alabamacollects on Whatnot, then tap Follow.",
        why: "You'll get a heads-up whenever we go live.",
        place: "our Whatnot shop",
        url: "https://www.whatnot.com/user/alabamacollects",
      };
    case "hip":
      return {
        name: "HipPostcard",
        head: "Favorite our store on HipPostcard",
        how: "Scan to open The Ephemeral State store on HipPostcard, then click Favorite this Seller.",
        howNoQr: "Open The Ephemeral State store on HipPostcard, then click Favorite this Seller.",
        why: "HipPostcard will email you when we list new cards.",
        place: "our HipPostcard store",
        url: "https://www.hippostcard.com/store/theephemeralstate",
      };
    default:
      return null;
  }
}
