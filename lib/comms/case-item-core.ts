// Which bin an inbox conversation's item is in (pure part). See
// case-item-core.test.mts. The lookups themselves are in case-item.ts.

/**
 * A title as a marketplace or its email shows it, cut down to what can be
 * compared with the item registry: no "Bundle of", no trailing "... and 1
 * more item", and letters and digits only, since marketplaces differ in
 * punctuation and slip invisible characters in. Null when too little is
 * left to tell one item from another.
 */
export function titleKey(title: string | null | undefined): string | null {
  let t = String(title ?? "").replace(/\s+/g, " ").trim();
  t = t.replace(/^bundle of\s+/i, "");
  const m = t.match(/^(.*?)\s*(?:\.{3}|…)(?:\s.*)?$/);
  if (m) t = m[1];
  const key = t.toLowerCase().replace(/[^a-z0-9]+/g, "");
  return key.length >= 12 ? key : null;
}

/** The same cut-down form, in SQL, for a registry title. */
export const SQL_TITLE_KEY = "regexp_replace(lower(title), '[^a-z0-9]+', '', 'g')";

/**
 * 1 = the titles are the same; 2 = the marketplace shows only the start of
 * the registry's title; 3 = the marketplace's text runs on past the
 * registry's title (Depop has no title of its own, only a description).
 */
export type TitleHit = ItemHit & { rank: 1 | 2 | 3; len: number };

/** The best of what a title lookup found: same title first; for rank 3, only the longest title that fits. */
export function bestTitleHits(hits: TitleHit[]): { hits: ItemHit[]; how: CaseItem["how"] } | null {
  if (!hits.length) return null;
  const rank = Math.min(...hits.map((h) => h.rank));
  let best = hits.filter((h) => h.rank === rank);
  if (rank === 3) {
    const longest = Math.max(...best.map((h) => h.len));
    best = best.filter((h) => h.len === longest);
  }
  return { hits: best, how: rank === 2 ? "title start" : "title" };
}

export type ItemHit = { bin: string | null; title: string | null };
export type CaseItem = {
  /** The bin, when every item found agrees on one. */
  bin: string | null;
  title: string | null;
  /** How it was found, in words Todd reads beside the bin. */
  how: "listing" | "title" | "title start";
  /** More than one bin fits (a shortened title): all of them, for him to choose. */
  maybe: string[];
};

/** Settle on a bin from the registry items a lookup found. */
export function settle(hits: ItemHit[], how: CaseItem["how"]): CaseItem | null {
  const bins = [...new Set(hits.map((h) => (h.bin ?? "").trim()).filter(Boolean))];
  if (!bins.length) return null;
  if (bins.length === 1) return { bin: bins[0], title: hits.find((h) => (h.bin ?? "").trim() === bins[0])?.title ?? null, how, maybe: [] };
  // Several items share the title or its start. A handful is worth showing; more is noise.
  return bins.length <= 4 ? { bin: null, title: null, how, maybe: bins.sort() } : null;
}
