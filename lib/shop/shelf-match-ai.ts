// The AI half of "More from the same shelf" (pure: prompts and reading the
// answers, so it can be unit-tested). Two small questions per package:
//   1. read:   what is this buyer likely collecting, and what words would
//              find more of it? ("Little Blue Book", "Tuskegee", "Elks")
//   2. choose: of about 40 real in-stock pieces, which four?
// The AI only ever picks numbers from a list, so it can't invent an item.

import type { MatchItem } from "./shelf-match-core";

export type Example = { bought: string; matched: string };
export type AiOrder = {
  lines: Array<{ title: string; price?: number | null; shelf?: string | null }>;
  history: string[];
  buyerState: string | null;
};

export const READ_SYSTEM = `You help a seller of vintage postcards, paper, records, books and collectibles choose what else to show a buyer. Given what someone just bought, say what they most likely collect.

Think like a dealer. The reason is usually ONE of:
- a place: the town, county or state named (most postcards, local paper, county histories and genealogy)
- a collecting field: railroads, scouting, ocean liners, golf, WWII, hymns, Black history
- a named line, brand, person, team or character: Hallmark Keepsake, Fiesta, The Simpsons, West Point
- the kind of thing itself: DVDs, southern gospel LPs, sewing patterns, 1960s baseball cards
Pick the reason a collector would, not the most common word. A dog on an Allentown postcard could be either: give both.
Earlier purchases are strong evidence when they agree with this one. Several items in one order: look for what they share. The state the buyer lives in only matters when the item is about that state.

Answer with JSON only:
{"about": "<what they collect, at most 8 words>", "find": ["<search phrase>", ...]}
"find": 2 to 6 short phrases (1 to 3 words) that would appear in the TITLES of other pieces they'd want, most specific first. Include close relatives not named in the title (nearby towns, the county, sister brands, other names for the field). No filler such as vintage, lot or postcard.`;

export const CHOOSE_SYSTEM = `You choose four pieces to print under "More from the same shelf" on a buyer's packing slip, from a numbered list of what is in stock.

Choose what this buyer would be glad to see:
- Same reason they bought: the same town beats the same state; the same line, maker, person or field beats a shared ordinary word ("house", "John", "corporation" mean nothing).
- Then the same kind of thing, then a price near what they paid.
- Four that belong together but are not near-copies of each other. If one order held different things, cover them.
- Never something tasteless beside what they bought.
Best first. If fewer than four truly fit, still give four, best available, and set "sure" to false. Also false when you are guessing at the reason.

Answer with JSON only: {"picks": [<number>, <number>, <number>, <number>], "sure": true or false}`;

const decode = (s: string) => s.replace(/&amp;/g, "&").replace(/&(apos|#0?39);/g, "'").replace(/&quot;/g, '"');
const list = (xs: string[]) => xs.map((x) => `- ${decode(x)}`).join("\n");

function orderText(o: AiOrder): string {
  return [
    `Bought:\n${o.lines.map((l) => `- ${decode(l.title)}${l.price ? ` ($${l.price})` : ""}${l.shelf ? ` [store shelf: ${decode(l.shelf)}]` : ""}`).join("\n")}`,
    o.history.length ? `Bought from us before:\n${list(o.history.slice(0, 12))}` : "",
    o.buyerState ? `Ships to: ${o.buyerState}` : "",
  ].filter(Boolean).join("\n\n");
}

/** Pure. `examples`: matches the seller made himself. */
export function readPrompt(o: AiOrder, examples: Example[]): string {
  const ex = examples.length ? `How the seller matched other orders himself:\n${examples.map((e) => `- ${decode(e.bought)} => ${decode(e.matched)}`).join("\n")}\n\n` : "";
  return `${ex}${orderText(o)}`;
}

/** Pure. `examples`: pieces the seller chose by hand for other orders. */
export function choosePrompt(o: AiOrder, about: string, stock: MatchItem[], examples: Example[]): string {
  const ex = examples.length ? `Pieces the seller chose himself for other orders:\n${examples.map((e) => `- ${decode(e.bought)} => ${decode(e.matched)}`).join("\n")}\n\n` : "";
  return `${ex}${orderText(o)}\n\nLikely collecting: ${about}\n\nIn stock:\n${stock.map((s, i) => `${i + 1}. ${decode(s.title)}${s.price ? ` ($${s.price})` : ""}`).join("\n")}`;
}

function json(text: string): Record<string, unknown> | null {
  const a = text.indexOf("{");
  const b = text.lastIndexOf("}");
  if (a < 0 || b <= a) return null;
  try {
    const v: unknown = JSON.parse(text.slice(a, b + 1));
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Pure: the first answer, or null when it can't be used. */
export function parseRead(text: string): { about: string; find: string[] } | null {
  const v = json(text);
  if (!v || typeof v.about !== "string" || !Array.isArray(v.find)) return null;
  const find = [...new Set(v.find.filter((x): x is string => typeof x === "string").map((x) => x.replace(/["\n]/g, " ").trim().slice(0, 40)).filter((x) => x.length > 2))].slice(0, 6);
  const about = v.about.replace(/\s+/g, " ").trim().slice(0, 80);
  return about ? { about, find } : null;
}

/** Pure: the second answer as items, ignoring numbers not on the list. */
export function parseChoose(text: string, stock: MatchItem[], limit = 4): { items: MatchItem[]; sure: boolean } | null {
  const v = json(text);
  if (!v || !Array.isArray(v.picks)) return null;
  const nums = [...new Set(v.picks.map(Number))].filter((n) => Number.isInteger(n) && n >= 1 && n <= stock.length).slice(0, limit);
  return nums.length ? { items: nums.map((n) => stock[n - 1]), sure: v.sure === true && nums.length === limit } : null;
}
