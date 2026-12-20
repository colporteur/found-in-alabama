// Pure pieces of the eBay second invoice label (no database), so they can
// be unit-tested. See invoice-page2.ts.

export type Page2Item = { title: string; price: string | null; img: string | null };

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
