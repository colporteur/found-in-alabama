// Price-check search terms (SEARCH-TERMS, Dec 31, 2026). Each draft can carry
// two sets of words, broad and tight, that become links to WorthPoint's
// own search page and to eBay's sold listings. Pure: safe in the browser.
//
// The line this must not cross (WorthPoint's Terms of Use bar robots, data
// mining and similar extraction tools): FIA only BUILDS the address. Todd
// clicks it and reads the page himself. Nothing here, or anywhere in FIA, may
// fetch, prefetch, frame, count or store anything from worthpoint.com, and a
// click opens one search, never a batch.

export type SearchTerms = {
  broad: string;
  tight: string;
  /** The title (or hint) the terms were made for, to notice when it changes. */
  forTitle: string | null;
  by: "claude" | "ai" | "hand";
  at: string;
};

export const BROAD_MAX_WORDS = 4;
export const TIGHT_MAX_WORDS = 8;
const MAX_CHARS = 100;

/** What the writers are told. Shared by FIA's own writer, the button and the
 *  Claude connector. */
export const SEARCH_TERMS_RULE = `search_broad and search_tight are words for looking up SOLD prices of comparable items (every word must appear in a result's title, so each extra word narrows it).
- search_broad: 2–${BROAD_MAX_WORDS} words that find the same KIND of item: its most telling subject, place, maker or series plus the format. Example: "Lima scrapbook".
- search_tight: 4–${TIGHT_MAX_WORDS} words that find THIS item or its closest match: the broad words plus what sets it apart (full place, maker, event, model, year). Example: "Lima Ohio high school scrapbook 1920s".
Use plain words another seller would put in a title. Leave out condition, size, color, piece counts, hype, filler ("vintage", "antique", "old", "rare", "lot") unless it defines the item, and anything uncertain. No punctuation, quotes or operators, no bin codes.`;

/** Plain words only: no quotes, operators or punctuation, no doubles. Pure. */
export function cleanTerms(raw: unknown, maxWords: number): string {
  if (typeof raw !== "string") return "";
  const seen = new Set<string>();
  const out: string[] = [];
  const words = raw
    .normalize("NFC")
    .replace(/[’‘`]/g, "'")
    // Keep letters, digits and the marks that live inside words and numbers.
    .replace(/[^\p{L}\p{M}\p{N}'&./-]+/gu, " ")
    .split(/\s+/);
  for (const w0 of words) {
    // A leading "-" would exclude the word on eBay.
    const w = w0.replace(/^['&./-]+|['&./-]+$/g, "");
    const key = w.toLowerCase();
    if (!w || seen.has(key)) continue;
    if (out.length >= maxWords || [...out, w].join(" ").length > MAX_CHARS) break;
    seen.add(key);
    out.push(w);
  }
  return out.join(" ");
}

/** Hand-typed terms may run longer than the writers'. */
export const HAND_MAX_WORDS = 15;

export function makeTerms(
  given: { broad?: unknown; tight?: unknown },
  forTitle: string | null,
  by: SearchTerms["by"],
  at = new Date().toISOString()
): SearchTerms | null {
  const hand = by === "hand";
  const broad = cleanTerms(given.broad, hand ? HAND_MAX_WORDS : BROAD_MAX_WORDS);
  const tight = cleanTerms(given.tight, hand ? HAND_MAX_WORDS : TIGHT_MAX_WORDS);
  return broad || tight ? { broad, tight, forTitle: forTitle?.trim() || null, by, at } : null;
}

/** Read what's stored in ai_meta.searchTerms; null when absent or unusable. */
export function parseTerms(v: unknown): SearchTerms | null {
  if (!v || typeof v !== "object") return null;
  const t = v as Record<string, unknown>;
  const str = (x: unknown) => (typeof x === "string" ? x : null);
  // "hand" limits: the terms were already trimmed when they were saved.
  const read = makeTerms(t, str(t.forTitle), "hand", str(t.at) ?? "");
  return read && { ...read, by: t.by === "claude" || t.by === "hand" ? t.by : "ai" };
}

/** A writer's terms replace the old ones; a save without any keeps them. */
export function nextTerms(
  previous: unknown,
  given: { broad: string; tight: string },
  title: string,
  by: "claude" | "ai"
): SearchTerms | null {
  return makeTerms(given, title, by) ?? parseTerms(previous);
}

const norm = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim().toLowerCase();

/** The title changed after the terms were made (they may still be fine). */
export function termsOutdated(t: SearchTerms, title: string | null): boolean {
  return !!norm(title) && norm(t.forTitle) !== norm(title);
}

const q = (terms: string) => encodeURIComponent(terms).replace(/%20/g, "+");

/** WorthPoint's own search page, as its search box builds it. */
export function worthPointUrl(terms: string): string {
  return `https://www.worthpoint.com/inventory/search?query=${q(terms)}&categories=`;
}

/** eBay sold listings (about the last 90 days), newest first. */
export function ebaySoldUrl(terms: string): string {
  return `https://www.ebay.com/sch/i.html?_nkw=${q(terms)}&LH_Sold=1&LH_Complete=1&_sop=13`;
}
