// "More from the same shelf" on the second invoice label: which in-stock
// pieces go best with what a buyer just bought. Pure (no database, no AI),
// so it can be unit-tested and replayed against past orders.
// lib/shop/shelf-match.ts loads the data and adds the AI pass.
//
// Every title is read into clues of different kinds:
//   place   the state (written out, "PA", or a state shelf)
//   word    each telling word; rarer in stock = stronger
//   phrase  two telling words side by side ("West Point", "Hallmark Keepsake")
//   theme   a collecting field told by any of several words (railroad:
//           locomotive, depot, PRR…)
//   format  what the thing is (postcard, LP, patch)
//   shelf   the store category
// Shared clues add up. On top, in small amounts: price near what they paid,
// just listed, same haul. What the buyer bought before, a clue shared by
// several items in the order, and living in the state the item is about
// raise the clues they agree with; none of them can carry a match alone.

import { PRICE_BAND, withDescendants, type Page2Item } from "./invoice-page2-core";

export type MatchItem = Page2Item & {
  id: string;
  /** Store category ids. */
  cats: string[];
  justIn?: boolean;
  haul?: string | null;
};
export type MatchLine = { title: string; price?: number | null; cats?: string[]; haul?: string | null };
export type MatchCat = { categoryId: string; parentCategoryId: string | null; name: string; catchAll?: boolean };

export type MatchOrder = {
  lines: MatchLine[];
  /** Titles this buyer bought from us before. */
  history?: string[];
  /** Two-letter state the package goes to. */
  buyerState?: string | null;
  /** What the AI pass says to look for: short phrases. A title holding one
   *  whole gets a strong push, one sharing its words a smaller one. */
  leads?: string[];
  /** Words from a search Todd set for this package. */
  search?: string | null;
  /** A shelf Todd picked for this package: only pieces on it. */
  shelf?: string | null;
};
export type Scored = { item: MatchItem; score: number; /** Strongest shared clues, for the screen. */ why: string[] };

// ─── reading a title ────────────────────────────────────────────────────────

const STATES: Record<string, string> = {
  alabama: "AL", alaska: "AK", arizona: "AZ", arkansas: "AR", california: "CA", colorado: "CO", connecticut: "CT", delaware: "DE", florida: "FL",
  georgia: "GA", hawaii: "HI", idaho: "ID", illinois: "IL", indiana: "IN", iowa: "IA", kansas: "KS", kentucky: "KY", louisiana: "LA", maine: "ME",
  maryland: "MD", massachusetts: "MA", michigan: "MI", minnesota: "MN", mississippi: "MS", missouri: "MO", montana: "MT", nebraska: "NE", nevada: "NV",
  "new hampshire": "NH", "new jersey": "NJ", "new mexico": "NM", "new york": "NY", "north carolina": "NC", "north dakota": "ND", ohio: "OH",
  oklahoma: "OK", oregon: "OR", pennsylvania: "PA", "rhode island": "RI", "south carolina": "SC", "south dakota": "SD", tennessee: "TN", texas: "TX",
  utah: "UT", vermont: "VT", virginia: "VA", washington: "WA", "west virginia": "WV", wisconsin: "WI", wyoming: "WY",
};
export const STATE_NAME: Record<string, string> = Object.fromEntries(
  Object.entries(STATES).map(([n, a]) => [a, n.replace(/\b[a-z]/g, (c) => c.toUpperCase())])
);
STATE_NAME.DC = "Washington, D.C.";
const CODES = new Set(Object.values(STATES));
const SHORT: Record<string, string> = { Ala: "AL", Tenn: "TN", Miss: "MS", Fla: "FL", Penna: "PA", Penn: "PA", Calif: "CA", Mich: "MI", Wis: "WI", Minn: "MN", Conn: "CT", Tex: "TX", Okla: "OK", Colo: "CO", Kans: "KS", NYC: "NY" };
const NAME_RE = new RegExp(`\\b(${Object.keys(STATES).sort((a, b) => b.length - a.length).join("|")})\\b`, "gi");

const decode = (s: string) =>
  String(s ?? "").replace(/&amp;/g, "&").replace(/&(apos|#0?39);/g, "'").replace(/&quot;/g, '"').replace(/&(lt|gt);/g, " ");

/** Pure: the states a title names. Two capitals count only as written on a
 *  card ("Asbury Park NJ"), never "Vintage CO" for "Company" or "LA" for "Los
 *  Angeles" when the state is spelled out as well. */
export function statesIn(title: string): string[] {
  let t = decode(title);
  const out = new Set<string>();
  // Capital city, not the state; people named Washington, Virginia, Georgia.
  t = t.replace(/\bWashington,?\s+D\.?\s?C\b\.?/gi, () => (out.add("DC"), " "));
  t = t.replace(/\b(George|Martha|Booker T\.?|Denzel|Dinah|Fort|Mount|Mt\.?|Port)\s+Washington\b/gi, " ");
  t = t.replace(/\b(Virginia)\s+(City|Woolf|Dare)\b/gi, " ").replace(/\bIndiana\s+(Jones|PA)\b/gi, (m) => (/PA$/.test(m) ? " PA" : " "));
  t = t.replace(/\bKansas City\b(?!\s*,?\s*(KS|Kansas)\b)/gi, () => (out.add("MO"), " "));
  for (const m of t.matchAll(NAME_RE)) out.add(STATES[m[1].toLowerCase()]);
  if (!out.size) {
    // After a capitalized word: "Lafayette IN", not "IN" in a shouted title.
    const shout = t === t.toUpperCase();
    if (!shout)
      for (const m of t.matchAll(/\b[A-Z][a-z'.]+,?\s+([A-Z]{2}|Ala|Tenn|Miss|Fla|Penna|Penn|Calif|Mich|Wis|Minn|Conn|Tex|Okla|Colo|Kans|NYC)\b(?!\s*&|')/g)) {
        const c = SHORT[m[1]] ?? m[1];
        // "Holly Springs Miss Postcard", not "Postcard Miss H. G. Reed" or "Ole Miss".
        if (m[1] === "Miss" && (/^(Ole|Postcard|Little|The|I|Will)\b/.test(m[0]) || /^\s+[A-Z][a-z]*\.?\s/.test(t.slice(m.index! + m[0].length)) && !/^\s+(Postcard|RPPC|Photo|Linen|Vintage|Antique|Real)/.test(t.slice(m.index! + m[0].length)))) continue;
        // "Pack Vol NM", "VG/NM": near mint, not New Mexico.
        if (m[1] === "NM" && !/^[A-Z][a-z'.]{3,},?\s/.test(m[0])) continue;
        if (CODES.has(c) && !(m[1] === "CO" || m[1] === "OK" || m[1] === "HI")) out.add(c);
        else if (m[1] === "CO" && !/\b(Railroad|Railway|Publishing|Mfg|Oil|Paper|Card)\s+CO\b/.test(m[0])) out.add("CO");
      }
    if (/\bNYC\b/.test(t)) out.add("NY");
  }
  return [...out];
}

// Words that say nothing about what someone collects.
const STOP = new Set(
  ("vintage vtg antique old rare lot set of the a an and or in on at for from with by to s t is it its as no not all new nwt nos vg vg+ nm ex good great nice fine original authentic " +
    "size small medium large mini big color colour black white red blue green yellow gold silver pink brown purple orange tan gray grey back front divided undivided unposted posted postmark postmarked " +
    "stamp stamped signed embossed printed print made usa us american early c circa ca 1st 2nd 3rd first second edition ed vol volume no. number pc pcs piece pieces x w h co inc company corp view views scene " +
    "scenic greetings greeting real de la el le le du des my you your i me up top best full single double one two three four five six series style type color colorful undated nib mib oop " +
    "january february march april may june july august september october november december mid century 1/2 era approx per item items different various assorted mixed collectible collectibles collection memorabilia ephemera " +
    "souvenir ink litho lithograph rare! htf hardcover softcover paperback book hc pb dj near mint condition used tone toned artist art").split(" ")
);

// What the thing is. Told apart from words so "postcard" never counts twice.
const FORMATS: [string, RegExp][] = [
  ["postcard", /\b(post\s?cards?|rppc)\b/i],
  ["photo", /\b(photos?|photographs?|snapshots?|cabinet card|cdv|tintype|negatives?|slides?)\b/i],
  ["LP", /\b(lps?|vinyl|33 ?rpm)\b/i],
  ["45", /\b(45 ?rpm|45s?|7")(?=\s|$)/i],
  ["CD", /\bcds?\b/i],
  ["DVD", /\b(dvds?|blu-?ray|vhs)\b/i],
  ["sheet music", /\b(sheet music|songbook)\b/i],
  ["sewing pattern", /\b(sewing patterns?|patterns? sewing|simplicity|butterick|mccall'?s|vogue \d|kwik sew)\b/i],
  ["patch", /\bpatch(es)?\b/i],
  ["pin", /\b(pins?|pinbacks?|lapel|buttons?|badges?)\b/i],
  ["sticker", /\b(stickers?|decals?)\b/i],
  ["trading card", /\b(topps|donruss|upper deck|fleer|bowman|tcg|trading cards?|rookie|rc|wotc|panini)\b/i],
  ["map", /\bmaps?\b/i],
  ["brochure", /\b(brochures?|pamphlets?|booklets?|leaflets?|flyers?|folder)\b/i],
  ["magazine", /\b(magazines?|issues?)\b/i],
  ["cookbook", /\b(cookbooks?|recipes?)\b/i],
  ["greeting card", /\b(birthday|valentine|christmas|greeting) cards?\b/i],
  ["letterhead", /\b(letterheads?|billheads?|invoice|receipt|envelope|cover)\b/i],
  ["ornament", /\bornaments?\b/i],
  ["figurine", /\b(figurines?|figures?|statues?)\b/i],
  ["license plate", /\b(license plates?|tags?)\b/i],
  ["ad", /\b(ads?|advertisements?)\b/i],
  ["program", /\b(programs?|playbill|tickets?|stubs?)\b/i],
  ["mug", /\b(mugs?|cups?|steins?)\b/i],
  ["clothing", /\b(shirts?|t-?shirt|jackets?|dress|pants|skirts?|sweaters?|hats?|caps?|blouses?|jeans|coat)\b/i],
];

// Collecting fields, each told by any of several words. Short on purpose:
// the AI pass and the word clues cover the long tail.
const THEMES: [string, RegExp][] = [
  ["railroad", /\b(railroads?|railways?|railroadiana|locomotives?|trains?|depot|caboose|streetcars?|trolley|amtrak|prr|csx|conrail|steam engine|rr)\b/i],
  ["military", /\b(military|army|navy|naval|marines?|usaf|usmc|wwii|wwi|ww2|ww1|world war|soldiers?|regiment|infantry|battleship|cadets?|artillery|air force|uss|war)\b/i],
  ["civil war", /\b(civil war|confederate|gettysburg|robert e\.? lee|stonewall|shiloh|chickamauga)\b/i],
  ["scouting", /\b(scouts?|scouting|bsa|jamboree|camporee|girl scouts?|cub scouts?)\b/i],
  ["christmas", /\b(christmas|xmas|santa|nativity|noel|reindeer|snowman)\b/i],
  ["halloween", /\b(halloween|witch(es)?|jack-?o-?lantern)\b/i],
  ["easter", /\b(easter)\b/i],
  ["golf", /\b(golf|golfer|putter|masters tournament|pga|fairway)\b/i],
  ["baseball", /\b(baseball|mlb|world series)\b/i],
  ["football", /\b(football|nfl|sugar bowl|super bowl)\b/i],
  ["basketball", /\b(basketball|nba)\b/i],
  ["hockey", /\b(hockey|nhl|echl)\b/i],
  ["space", /\b(nasa|apollo|space shuttle|astronauts?|rocket|spacecraft|skylab)\b/i],
  ["aviation", /\b(airlines?|airport|aircraft|airplanes?|aviation|pan am|biplane|zeppelin|jets?)\b/i],
  ["ship", /\b(steamships?|steamboats?|ocean liner|cruise|ferry|riverboat|paddlewheel)\b/i],
  ["political", /\b(political|campaign|election|republican|democrat(ic)?|presidential|president|nixon|kennedy|jfk|reagan|roosevelt|eisenhower|goldwater|wallace|carter)\b/i],
  ["hymn & gospel", /\b(hymns?|hymnals?|gospel|quartet|worship|choir)\b/i],
  ["church", /\b(church(es)?|methodist|baptist|lutheran|catholic|presbyterian|episcopal|cathedral|chapel|bible|sunday school)\b/i],
  ["theology", /\b(commentary|theology|theological|sermons?|exegesis|corinthians|romans|galatians|genesis)\b/i],
  ["genealogy", /\b(genealogy|genealogical|wills|court records|tax digests?|census|cemetery|family history|county history|heritage)\b/i],
  ["Black history", /\b(hbcu|civil rights|african american|black americana|negro|tuskegee institute|naacp|martin luther king)\b/i],
  ["Disney", /\b(disney|mickey|donald duck|epcot|magic kingdom|disneyland)\b/i],
  ["world's fair", /\b(world'?s fairs?|expositions?|expo|centennial)\b/i],
  ["amusement park", /\b(amusement|carousel|roller coaster|boardwalk|circus|carnival|six flags)\b/i],
  ["motel & roadside", /\b(motels?|motor court|tourist court|diner|roadside|route 66)\b/i],
  ["automobile", /\b(automobiles?|cars?|ford|chevrolet|chevy|dodge|buick|cadillac|studebaker|pontiac|truck|motorcycles?|harley)\b/i],
  ["soda", /\b(coca-?cola|coke|pepsi|dr\.? pepper|soda|nehi|royal crown)\b/i],
  ["beer & tobacco", /\b(beer|brewery|brewing|whiskey|bourbon|tobacco|cigarettes?|cigars?|ashtray|matchbook)\b/i],
  ["dog", /\b(dogs?|pupp(y|ies)|dachshund|terrier|spaniel|collie|poodle|hound|beagle)\b/i],
  ["cat", /\b(cats?|kittens?)\b/i],
  ["college", /\b(university|college|campus|fraternity|sorority)\b/i],
  ["nature & parks", /\b(national parks?|yellowstone|yosemite|grand canyon|smok(y|ies)|smoky mountains?|glacier)\b/i],
];

// Titles repeat words; read each once.
const memo = new Map<string, { isFormat: boolean; told: boolean }>();
function wordFacts(raw: string) {
  let f = memo.get(raw);
  if (!f) {
    if (memo.size > 60_000) memo.clear();
    f = {
      isFormat: FORMATS.some(([, re]) => re.test(raw)) && !/^(simplicity|butterick|vogue|topps|donruss|fleer|bowman)$/i.test(raw),
      told: THEMES.some(([, re]) => re.test(raw)),
    };
    memo.set(raw, f);
  }
  return f;
}

const stem = (w: string) =>
  w.length > 4 && w.endsWith("ies") ? w.slice(0, -3) + "y" : w.length > 3 && w.endsWith("s") && !/(ss|us|is|as)$/.test(w) ? w.slice(0, -1) : w;

export type Clue = {
  key: string;
  kind: "place" | "word" | "phrase" | "theme" | "format" | "shelf";
  label: string;
  /** This word is what told the theme, so it is already counted there. */
  told?: boolean;
};

/** Pure: a title's clues (without its shelf). */
export function readTitle(title: string): Clue[] {
  const t = decode(title);
  const out = new Map<string, Clue>();
  const add = (kind: Clue["kind"], key: string, label: string, told = false) => {
    const k = `${kind}:${key}`;
    if (!out.has(k)) out.set(k, { key: k, kind, label, told });
  };
  const states = statesIn(t);
  for (const s of states) add("place", s, STATE_NAME[s] ?? s);
  for (const [name, re] of THEMES) if (re.test(t)) add("theme", name, name);
  const formats = FORMATS.filter(([, re]) => re.test(t)).map(([n]) => n);
  for (const f of formats) add("format", f, f);
  // State names, formats and years are counted above or not at all.
  const spoken = t.replace(NAME_RE, " | ").replace(/[^A-Za-z0-9'&-]+/g, " ").split(/\s+/);
  let prev: { s: string; raw: string; told: boolean } | null = null;
  for (const rawWord of spoken) {
    const raw = rawWord.replace(/^['&-]+|['&-]+$/g, "").replace(/'s$/i, "");
    const w = raw.toLowerCase();
    const state = (CODES.has(raw) && states.includes(raw)) || (raw in SHORT && states.includes(SHORT[raw]));
    if (!w || w.length < 2 || STOP.has(w) || state || /^[\d'.-]+s?$/.test(w) || /^c?\d{4}s?$/.test(w) || /\d.*\d.*\d.*\d/.test(w)) {
      // "Rock of Ages" keeps its pair; anything longer breaks it.
      if (!/^(of|the|and|&|in)$/.test(w)) prev = null;
      continue;
    }
    const s = stem(w);
    const { isFormat, told } = wordFacts(raw);
    if (!isFormat) add("word", s, raw, told);
    if (prev && !isFormat) add("phrase", `${prev.s} ${s}`, `${prev.raw} ${raw}`, told && prev.told);
    prev = isFormat ? null : { s, raw, told };
  }
  return [...out.values()];
}

// ─── the stock, indexed ─────────────────────────────────────────────────────

export type StockIndex = {
  items: MatchItem[];
  /** Pieces that name a place. */
  placed: Set<string>;
  /** clue → item positions. */
  posts: Map<string, number[]>;
  /** clue → strength. */
  weight: Map<string, number>;
  labels: Map<string, string>;
  parent: Map<string, string | null>;
  cats: MatchCat[];
  catName: Map<string, string>;
  catchAll: Set<string>;
};

/** A category's clues: its own shelf and, for "Found in Other States >
 *  Ohio", the state. */
function shelfClues(ids: string[] | undefined, ix: Pick<StockIndex, "catName" | "catchAll">): Clue[] {
  const out: Clue[] = [];
  for (const id of new Set(ids ?? [])) {
    const name = ix.catName.get(id);
    if (!name) continue;
    const st = STATES[name.toLowerCase()];
    if (st) out.push({ key: `place:${st}`, kind: "place", label: STATE_NAME[st] });
    else if (/\balabama\b/i.test(name)) out.push({ key: "place:AL", kind: "place", label: "Alabama" });
    if (!st && !ix.catchAll.has(id) && !/^(other|modern|vintage americana|collectibles|lots)\b/i.test(name)) out.push({ key: `shelf:${id}`, kind: "shelf", label: name });
  }
  return out;
}

// Things people buy as that thing: a DVD buyer wants DVDs, a card collector
// wants cards. Elsewhere (postcard, pin, brochure) the subject leads.
const BOUND = new Set(["CD", "DVD", "LP", "45", "sewing pattern", "trading card", "license plate", "sheet music", "cookbook"].map((f) => `format:${f}`));

const KIND: Record<Clue["kind"], number> = { place: 1.7, word: 1, phrase: 0.7, theme: 0.9, format: 0.55, shelf: 0.6 };

export function buildIndex(items: MatchItem[], cats: MatchCat[]): StockIndex {
  const ix: StockIndex = {
    items,
    placed: new Set(),
    posts: new Map(),
    weight: new Map(),
    labels: new Map(),
    parent: new Map(cats.map((c) => [c.categoryId, c.parentCategoryId])),
    cats,
    catName: new Map(cats.map((c) => [c.categoryId, decode(c.name).trim()])),
    catchAll: new Set(cats.filter((c) => c.catchAll).map((c) => c.categoryId)),
  };
  const kinds = new Map<string, Clue["kind"]>();
  const groups: string[][] = items.map((it, i) => {
    const clues = new Map([...readTitle(it.title), ...shelfClues(it.cats, ix)].map((c) => [c.key, c]));
    for (const c of clues.values()) {
      const list = ix.posts.get(c.key);
      if (list) list.push(i);
      else {
        ix.posts.set(c.key, [i]);
        ix.labels.set(c.key, c.label);
        kinds.set(c.key, c.kind);
      }
    }
    if ([...clues.values()].some((c) => c.kind === "place")) ix.placed.add(it.id);
    return [...clues.values()].filter((c) => c.kind === "place" || c.kind === "shelf" || c.kind === "theme").map((c) => c.key);
  });
  for (const [key, list] of ix.posts) {
    const kind = kinds.get(key)!;
    // Rare is telling, but a word seen once or twice is often just a name.
    const rare = Math.log((items.length + 1) / Math.max(list.length, 4));
    let focus = 1;
    if (kind === "word" || kind === "phrase") {
      // How much a word keeps to one shelf, place or field: "Hallmark" and
      // "Pittsburgh" do, "house" and "John" don't.
      const n = new Map<string, number>();
      for (const i of list) for (const g of groups[i]) n.set(g, (n.get(g) ?? 0) + 1);
      const top = Math.max(0, ...n.values()) / list.length;
      focus = list.length < 3 ? 0.55 : 0.3 + 0.8 * top;
    }
    ix.weight.set(key, rare * focus * KIND[kind] * (BOUND.has(key) ? 2 : 1));
  }
  return ix;
}

// ─── matching ───────────────────────────────────────────────────────────────

export const HISTORY = 0.35;

/** Pure: how much each clue counts for one order. */
export function orderClues(order: MatchOrder, ix: StockIndex): Map<string, number> {
  const per = order.lines.map((l) => {
    const m = new Map([...readTitle(l.title), ...shelfClues(l.cats, ix)].map((c) => [c.key, c]));
    return m;
  });
  const want = new Map<string, number>();
  const lines = Math.max(1, per.length);
  const seen = new Map<string, number>();
  for (const m of per) for (const k of m.keys()) seen.set(k, (seen.get(k) ?? 0) + 1);
  // In a package of several items, a clue they share is what the buyer
  // collects; one item's own clues still count.
  for (const [k, n] of seen) want.set(k, (lines === 1 ? 1 : 0.6 + 0.9 * (n > 1 ? n / lines : 0)) * (per.some((m) => m.get(k)?.told) ? 0.45 : 1));
  const past = new Map<string, number>();
  for (const t of order.history ?? []) for (const c of readTitle(t)) past.set(c.key, (past.get(c.key) ?? 0) + 1);
  for (const [k, n] of past) {
    if (want.has(k)) want.set(k, want.get(k)! * 1.5);
    else if (n > 1) want.set(k, HISTORY);
  }
  // Someone in Ohio buying an Ohio card is likely after home. Living in Ohio
  // and buying a Texas card says nothing, so it adds nothing.
  const home = order.buyerState ? `place:${order.buyerState}` : null;
  if (home && want.has(home)) {
    want.set(home, want.get(home)! * 1.3);
  }
  for (const lead of order.leads ?? []) for (const c of readTitle(lead)) want.set(c.key, Math.max(1.4, want.get(c.key) ?? 0));
  for (const c of order.search ? readTitle(order.search) : []) want.set(c.key, Math.max(3, want.get(c.key) ?? 0));
  return want;
}

/** What a whole lead phrase in a title is worth (a strong word is about 8). */
const LEAD = 8;

const norm = (t: string) => decode(t).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Pure: the best-matching pieces in stock, best first. */
export function rankStock(order: MatchOrder, ix: StockIndex, opts: { target?: number | null; limit?: number; allow?: (it: MatchItem) => boolean } = {}): Scored[] {
  const want = orderClues(order, ix);
  const hits = new Map<number, { s: number; by: [string, number][] }>();
  for (const [key, mult] of want) {
    const w = (ix.weight.get(key) ?? 0) * mult;
    if (w <= 0) continue;
    for (const i of ix.posts.get(key) ?? []) {
      const h = hits.get(i) ?? { s: 0, by: [] };
      h.s += w;
      h.by.push([key, w]);
      hits.set(i, h);
    }
  }
  // Whole phrases, so "Little Blue Book" works though each word is common.
  const phrases = [...(order.leads ?? []), ...(order.search ? [order.search] : [])].map(norm).filter((p) => p.length > 2);
  if (phrases.length)
    ix.items.forEach((it, i) => {
      const t = ` ${norm(it.title)} `;
      const p = phrases.find((x) => t.includes(` ${x} `) || t.includes(` ${x}s `));
      if (!p) return;
      const h = hits.get(i) ?? { s: 0, by: [] };
      h.s += LEAD;
      h.by.push([`"${p}"`, LEAD]);
      hits.set(i, h);
    });
  // What the order is about, to hold back pieces from somewhere else or of
  // another kind when the buyer's own is that specific.
  const keys = [...want.keys()];
  const places = keys.filter((k) => k.startsWith("place:"));
  const bound = keys.filter((k) => BOUND.has(k));
  const shelf = order.shelf ? new Set(withDescendants(ix.cats, order.shelf)) : null;
  if (shelf) ix.items.forEach((it, i) => { if (!hits.has(i) && it.cats.some((c) => shelf.has(c))) hits.set(i, { s: 0, by: [] }); });
  const bought = new Set(order.lines.map((l) => norm(l.title)));
  const hauls = new Set(order.lines.map((l) => l.haul).filter(Boolean));
  const target = opts.target && opts.target > 0 ? opts.target : null;
  const out: Scored[] = [];
  for (const [i, h] of hits) {
    const item = ix.items[i];
    if (bought.has(norm(item.title)) || (shelf && !item.cats.some((c) => shelf.has(c))) || (opts.allow && !opts.allow(item))) continue;
    let s = h.s;
    const on = (list: string[]) => h.by.some(([k]) => list.includes(k));
    if (places.length && !on(places)) s *= ix.placed.has(item.id) ? 0.6 : 0.85;
    if (bound.length && !on(bound)) s *= 0.7;
    const p = Number(item.price);
    if (target && item.price && p > 0) {
      const gap = Math.abs(Math.log(p / target));
      // Near their price is better, but a match far from it still beats a
      // stranger at the same price.
      s = p >= target * PRICE_BAND.low && p <= target * PRICE_BAND.high ? s + 1.5 - gap : s * (1 - Math.min(0.35, gap * 0.13));
    }
    if (item.justIn) s += 0.6;
    // Same haul breaks ties between pieces that already match.
    if (item.haul && hauls.has(item.haul) && h.s >= 5) s += 1.2;
    out.push({ item, score: s, why: h.by.sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k]) => ix.labels.get(k) ?? k) });
  }
  return out.sort((a, b) => b.score - a.score || Number(b.item.id) - Number(a.item.id)).slice(0, opts.limit ?? 60);
}

/** Pure: the list to print, best first but not four of the same thing: a
 *  piece loses ground for each clue it shares with those already chosen
 *  beyond what the order itself asked for, and near-copies are skipped. */
export function varied(list: Scored[], limit: number): Scored[] {
  const left = list.map((x) => ({ x, clues: new Set(readTitle(x.item.title).filter((c) => c.kind === "word" || c.kind === "phrase").map((c) => c.key)) }));
  const out: typeof left = [];
  const heads = new Set<string>();
  while (left.length && out.length < limit) {
    let at = 0;
    let best = -Infinity;
    left.forEach((l, i) => {
      let same = 0;
      for (const o of out) {
        let n = 0;
        for (const k of l.clues) if (o.clues.has(k)) n++;
        same = Math.max(same, n / Math.max(1, Math.min(l.clues.size, o.clues.size)));
      }
      const v = l.x.score * (1 - 0.35 * Math.max(0, same - 0.4));
      if (v > best) (best = v), (at = i);
    });
    const [take] = left.splice(at, 1);
    const head = norm(take.x.item.title).split(" ").slice(0, 6).join(" ");
    if (heads.has(head)) continue;
    heads.add(head);
    out.push(take);
  }
  return out.map((o) => o.x);
}

/** The top match has at least this score when the rules are on firm ground
 *  (see docs/SHELF-MATCH.md). Below it the screen
 *  says "worth a look". */
export const SURE = 14;

/** Pure: the two-letter state on a mailing address ("Dayton, OH 45402"). */
export function stateOfAddress(lines: string[]): string | null {
  for (const l of [...lines].reverse()) {
    const m = /(?:^|[\s,])([A-Za-z]{2})\.?\s+\d{5}(?:-\d{4})?\b/.exec(l);
    if (m && CODES.has(m[1].toUpperCase())) return m[1].toUpperCase();
  }
  return null;
}
