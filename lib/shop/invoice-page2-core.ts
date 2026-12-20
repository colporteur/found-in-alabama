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
