// "More from the same shelf" on the second invoice label: loads what the
// matcher needs, runs the rules (shelf-match-core.ts) and, when asked, the AI
// pass (shelf-match-ai.ts). docs/SHELF-MATCH.md explains the whole thing.
//
//   matchByRules   every package, when the invoice page opens. No AI.
//   matchWithAi    one package, asked for by the screen after it opens. The
//                  answer is saved, so each package is asked about once.
//   saveChosen     what Todd picked by hand, so later answers can learn.
//
// Everything degrades: no AI, the rules' list stays; no table yet (migration
// 0084), nothing is saved; no index, page.tsx uses the old shelf list.

import { createHash } from "node:crypto";
import { db } from "@/db";
import { sql } from "drizzle-orm";
import { JUST_IN_DAYS } from "@/lib/ebay/newsletter-core";
import { gatewayChat } from "@/lib/gateway";
import { addressLabels } from "@/lib/labels/address";
import { embedTexts, vectorLiteral } from "@/lib/search/embed";
import { choosePicks, typicalPrice, type Page2Item } from "./invoice-page2-core";
import { cleanPitchSearch } from "./invoice-search";
import { buildIndex, rankStock, stateOfAddress, SURE, varied, type MatchCat, type MatchItem, type MatchLine, type MatchOrder, type Scored, type StockIndex } from "./shelf-match-core";
import { CHOOSE_SYSTEM, choosePrompt, parseChoose, parseRead, READ_SYSTEM, readPrompt, type Example } from "./shelf-match-ai";

type Row = Record<string, unknown>;
async function rows(q: ReturnType<typeof sql>): Promise<Row[]> {
  const res = (await db.execute(q)) as { rows?: Row[] };
  return res.rows ?? [];
}

/** Gateway alias; the model behind it is set on Admin → AI Models. */
const MODEL = "fia-cheap";
const UUID = /^[0-9a-f-]{36}$/i;
const idList = (ids: string[]) => sql`${`{${ids.join(",")}}`}::uuid[]`;

export type ShelfMatch = {
  items: Page2Item[];
  by: "rules" | "ai";
  /** What the AI thinks the buyer collects. */
  about: string | null;
  /** False = worth a look before printing. */
  sure: boolean;
};

// ─── stock ──────────────────────────────────────────────────────────────────

type Stock = { ix: StockIndex; /** venue → item id → its price there. */ venue: Map<string, Map<string, string | null>> };
const STOCK_MS = 5 * 60_000;
let stock: { at: number; p: Promise<Stock> } | null = null;

async function loadStock(): Promise<Stock> {
  const [items, cats, live] = await Promise.all([
    rows(sql`
      SELECT l.item_id, l.title, l.price::text AS price, l.primary_image_url AS img, l.store_category_1_id AS c1, l.store_category_2_id AS c2,
             (l.start_time > now() - make_interval(days => ${JUST_IN_DAYS})) AS just_in, r.haul
      FROM ebay_listings l
      LEFT JOIN (SELECT primary_ebay_item_id, max(haul_post_slug) AS haul FROM registry_items WHERE primary_ebay_item_id IS NOT NULL GROUP BY 1) r
        ON r.primary_ebay_item_id = l.item_id
      WHERE l.quantity > 0`),
    rows(sql`SELECT category_id, parent_category_id, name, is_other_bucket FROM ebay_store_categories`),
    rows(sql`
      SELECT r.primary_ebay_item_id AS item_id, jsonb_object_agg(v.venue, v.price::text) AS prices
      FROM venue_listings v JOIN registry_items r ON r.id = v.registry_item_id
      JOIN ebay_listings l ON l.item_id = r.primary_ebay_item_id AND l.quantity > 0
      WHERE v.status = 'live' AND v.venue <> 'ebay'
      GROUP BY 1`),
  ]);
  const matchCats: MatchCat[] = cats.map((c) => ({
    categoryId: String(c.category_id),
    parentCategoryId: c.parent_category_id ? String(c.parent_category_id) : null,
    name: String(c.name),
    catchAll: c.is_other_bucket === true || /^(other|new arrivals|placeholder category)$/i.test(String(c.name)),
  }));
  const venue = new Map<string, Map<string, string | null>>();
  for (const r of live)
    for (const [k, price] of Object.entries((r.prices ?? {}) as Record<string, string | null>)) {
      if (!venue.has(k)) venue.set(k, new Map());
      venue.get(k)!.set(String(r.item_id), price);
    }
  return {
    venue,
    ix: buildIndex(
      items.map((r) => ({
        id: String(r.item_id),
        title: String(r.title ?? ""),
        price: r.price == null ? null : String(r.price),
        img: r.img == null ? null : String(r.img),
        cats: [r.c1, r.c2].filter(Boolean).map(String),
        justIn: r.just_in === true,
        haul: (r.haul as string | null) ?? null,
      })),
      matchCats
    ),
  };
}

function getStock(): Promise<Stock> {
  if (!stock || Date.now() - stock.at > STOCK_MS) {
    const p = loadStock();
    stock = { at: Date.now(), p };
    p.catch(() => (stock = null));
  }
  return stock.p;
}

/** What may be named for a marketplace: live there, at its price there. */
function onVenue(s: Stock, venue: string) {
  const there = venue === "ebay" ? null : s.venue.get(venue) ?? new Map<string, string | null>();
  return {
    allow: (it: MatchItem) => !there || there.has(it.id),
    show: (it: MatchItem): Page2Item => ({ id: it.id, title: it.title, price: there?.get(it.id) ?? it.price, img: it.img }),
  };
}

// ─── orders ─────────────────────────────────────────────────────────────────

type Loaded = { id: string; venue: string; order: MatchOrder & { history: string[] }; target: number | null; key: string };

async function loadOrders(ids: string[]): Promise<Loaded[]> {
  const clean = ids.filter((x) => UUID.test(x)).slice(0, 500);
  if (!clean.length) return [];
  const [lines, past, labels] = await Promise.all([
    // A sold listing soon leaves the eBay copy, so its shelf also comes from
    // the sold record or FIA's own draft.
    rows(sql`
      SELECT o.id, o.venue, o.pitch_category_id, o.pitch_search, l.title, l.price,
             COALESCE(el.store_category_1_id, s.category_1_id, d.cats->>0) AS c1,
             CASE WHEN el.item_id IS NOT NULL THEN el.store_category_2_id ELSE COALESCE(s.category_2_id, d.cats->>1) END AS c2,
             r.haul_post_slug AS haul
      FROM ship_orders o JOIN ship_order_lines l ON l.order_id = o.id
      LEFT JOIN sale_events e ON e.id = l.sale_event_id
      LEFT JOIN registry_items r ON r.id = l.registry_item_id
      LEFT JOIN ebay_listings el ON el.item_id = COALESCE(e.ebay_item_id, r.primary_ebay_item_id)
      LEFT JOIN sold_items s ON s.registry_item_id = r.id
      LEFT JOIN LATERAL (SELECT x.store_category_ids AS cats FROM listing_drafts x WHERE x.registry_item_id = r.id ORDER BY x.updated_at DESC LIMIT 1) d ON true
      WHERE o.id = ANY(${idList(clean)}) ORDER BY o.id, l.created_at, l.id`),
    rows(sql`
      SELECT o.id, l.title FROM ship_orders o
      JOIN ship_orders p ON p.venue = o.venue AND lower(p.buyer_username) = lower(o.buyer_username) AND p.id <> o.id AND p.sold_at <= o.sold_at
        AND p.merged_into IS NULL AND p.status <> 'cancelled'
      JOIN ship_order_lines l ON l.order_id = p.id
      WHERE o.id = ANY(${idList(clean)}) AND o.buyer_username IS NOT NULL
      ORDER BY p.sold_at DESC LIMIT 2000`),
    addressLabels([], clean).catch(() => []),
  ]);
  const history = new Map<string, string[]>();
  for (const r of past) {
    const k = String(r.id);
    const list = history.get(k) ?? [];
    if (r.title && list.length < 20) list.push(String(r.title));
    history.set(k, list);
  }
  const state = new Map(labels.map((a) => [a.key.slice(2), stateOfAddress(a.lines)]));
  const out = new Map<string, Loaded>();
  for (const r of lines) {
    const id = String(r.id);
    let o = out.get(id);
    if (!o) {
      const search = cleanPitchSearch(r.pitch_search);
      const shelf = search?.category ?? /^(?:(?:fia|tes|rnr):)?(\d+)$/.exec(String(r.pitch_category_id ?? ""))?.[1] ?? null;
      o = {
        id,
        venue: String(r.venue),
        order: { lines: [], history: history.get(id) ?? [], buyerState: state.get(id) ?? null, search: search?.q.replace(/"/g, "") || null, shelf },
        target: null,
        key: "",
      };
      out.set(id, o);
    }
    const line: MatchLine = {
      title: String(r.title ?? ""),
      price: r.price == null ? null : Number(r.price),
      cats: [r.c1, r.c2].filter(Boolean).map(String),
      haul: (r.haul as string | null) ?? null,
    };
    o.order.lines.push(line);
  }
  for (const o of out.values()) {
    o.target = typicalPrice(o.order.lines.map((l) => l.price));
    // An item added, or a new shelf or search, asks the AI again.
    o.key = createHash("sha1").update(JSON.stringify([o.order.lines.map((l) => l.title).sort(), o.order.shelf, o.order.search])).digest("hex").slice(0, 16);
  }
  return [...out.values()];
}

// ─── rules ──────────────────────────────────────────────────────────────────

const LIST = 24;

function rules(s: Stock, o: Loaded, leads: string[] = [], limit = LIST): Scored[] {
  const { allow } = onVenue(s, o.venue);
  return varied(rankStock({ ...o.order, leads }, s.ix, { target: o.target, allow, limit: limit * 5 }), limit);
}

/** The matches to show when the invoice page opens: a saved AI answer when
 *  there is one (pieces since sold dropped), then the rules' list. */
export async function matchByRules(ids: string[]): Promise<Map<string, ShelfMatch>> {
  const [s, orders, saved] = await Promise.all([getStock(), loadOrders(ids), loadSaved(ids)]);
  const byId = new Map(s.ix.items.map((x) => [x.id, x]));
  const out = new Map<string, ShelfMatch>();
  for (const o of orders) {
    const { allow, show } = onVenue(s, o.venue);
    const list = rules(s, o);
    const ai = saved.get(o.id);
    const first = ai && ai.key === o.key ? ai.picks.map((p) => byId.get(p)).filter((x): x is MatchItem => !!x && allow(x)) : [];
    out.set(o.id, {
      items: together(first, list.map((x) => x.item), o, show),
      by: first.length ? "ai" : "rules",
      about: first.length ? ai!.about : null,
      sure: first.length ? ai!.sure && first.length >= 4 : (list[0]?.score ?? 0) >= SURE && list.length >= 4,
    });
  }
  return out;
}

function together(first: MatchItem[], rest: MatchItem[], o: Loaded, show: (it: MatchItem) => Page2Item): Page2Item[] {
  const ids = new Set(first.map((x) => x.id));
  return choosePicks([...first, ...rest.filter((x) => !ids.has(x.id))].map(show), o.order.lines.map((l) => l.title), LIST);
}

// ─── AI ─────────────────────────────────────────────────────────────────────

/** In-stock pieces closest in meaning to what was bought (the site search's
 *  vectors): finds relatives that share no words. */
async function byMeaning(s: Stock, o: Loaded, about: string): Promise<MatchItem[]> {
  const text = `${o.order.lines.map((l) => l.title).join("\n")}\n${about}`.slice(0, 2000);
  const [v] = await embedTexts([text]);
  const lit = vectorLiteral(v);
  const near = await rows(sql`SELECT item_id FROM search_index WHERE embedding IS NOT NULL ORDER BY embedding <=> ${lit}::vector LIMIT 60`);
  const byId = new Map(s.ix.items.map((x) => [x.id, x]));
  const { allow } = onVenue(s, o.venue);
  const bought = new Set(o.order.lines.map((l) => l.title.toLowerCase()));
  return near.map((r) => byId.get(String(r.item_id))).filter((x): x is MatchItem => !!x && allow(x) && !bought.has(x.title.toLowerCase()));
}

async function ask(system: string, content: string): Promise<{ text: string; model: string }> {
  return gatewayChat({ model: MODEL, app: "fia-shelf-match", system, content, maxTokens: 400 });
}

/** One package, with AI. Null when it couldn't (the rules' list stands). */
export async function matchWithAi(id: string): Promise<ShelfMatch | null> {
  const [s, [o]] = await Promise.all([getStock(), loadOrders([id])]);
  if (!o || !o.order.lines.some((l) => l.title)) return null;
  const { show } = onVenue(s, o.venue);
  const [shelves, chosen] = await Promise.all([shelfExamples(o.id), chosenExamples(o.id)]);
  const ai = {
    lines: o.order.lines.map((l) => ({ title: l.title, price: l.price, shelf: (l.cats ?? []).map((c) => s.ix.catName.get(c)).filter(Boolean).join(", ") || null })),
    history: o.order.history,
    buyerState: o.order.buyerState ?? null,
  };
  const first = await ask(READ_SYSTEM, readPrompt(ai, shelves));
  const read = parseRead(first.text);
  if (!read) return null;
  // Todd's own search or shelf for this package says what it is about.
  if (o.order.search) read.about = `${o.order.search} (the seller's own choice)`;
  // The pool: the rules with and without the AI's phrases, then meaning.
  const inShelf = o.order.shelf ? new Set(rankStock({ lines: [], shelf: o.order.shelf }, s.ix, { limit: Infinity }).map((x) => x.item.id)) : null;
  const near = await byMeaning(s, o, read.about).catch((err) => (console.error("[shelf match] meaning lookup failed", err), [] as MatchItem[]));
  const led = rules(s, o, read.find).map((x) => x.item);
  const plain = rules(s, o).map((x) => x.item);
  const pool: MatchItem[] = [];
  const seen = new Set<string>();
  for (const [list, n] of [[led, 20], [plain, 10], [near.filter((x) => !inShelf || inShelf.has(x.id)), 14]] as const) {
    let k = 0;
    for (const x of list) {
      if (k >= n) break;
      if (seen.has(x.id)) continue;
      seen.add(x.id);
      pool.push(x);
      k++;
    }
  }
  if (!pool.length) return null;
  const second = await ask(CHOOSE_SYSTEM, choosePrompt(ai, read.about, pool.map((x) => ({ ...x, price: show(x).price })), chosen));
  const got = parseChoose(second.text, pool);
  if (!got) return null;
  const match: ShelfMatch = { items: together(got.items, [...led, ...plain], o, show), by: "ai", about: read.about, sure: got.sure };
  await rows(sql`
    INSERT INTO invoice_matches (ship_order_id, match_key, about, sure, picks, model, matched_at)
    VALUES (${o.id}::uuid, ${o.key}, ${read.about}, ${got.sure}, ${JSON.stringify(got.items.map((x) => ({ id: x.id, title: x.title })))}::jsonb, ${second.model}, now())
    ON CONFLICT (ship_order_id) DO UPDATE SET match_key = EXCLUDED.match_key, about = EXCLUDED.about, sure = EXCLUDED.sure,
      picks = EXCLUDED.picks, model = EXCLUDED.model, matched_at = now()`).catch((err) => console.error("[shelf match] not saved", err));
  return match;
}

// ─── saved answers and Todd's own choices ───────────────────────────────────

type Saved = { key: string; about: string | null; sure: boolean; picks: string[] };

async function loadSaved(ids: string[]): Promise<Map<string, Saved>> {
  const clean = ids.filter((x) => UUID.test(x)).slice(0, 500);
  if (!clean.length) return new Map();
  const list = await rows(sql`SELECT ship_order_id, match_key, about, sure, picks FROM invoice_matches WHERE ship_order_id = ANY(${idList(clean)}) AND picks IS NOT NULL`).catch(() => []);
  return new Map(
    list.map((r) => [
      String(r.ship_order_id),
      { key: String(r.match_key), about: (r.about as string | null) ?? null, sure: r.sure === true, picks: (Array.isArray(r.picks) ? (r.picks as Page2Item[]) : []).map((p) => String(p.id)) },
    ])
  );
}

const cleanItems = (v: unknown, max: number) =>
  (Array.isArray(v) ? (v as Page2Item[]) : [])
    .filter((p) => p && typeof p.id === "string" && /^\d{6,20}$/.test(p.id) && typeof p.title === "string")
    .slice(0, max)
    .map((p) => ({ id: p.id!, title: p.title.slice(0, 200) }));

/** What Todd picked by hand for a package, beside what it had offered. An
 *  empty list (he took his picks back) clears it. */
export async function saveChosen(id: string, shown: unknown, chosen: unknown): Promise<void> {
  if (!UUID.test(id)) throw new Error("Bad package id");
  const c = cleanItems(chosen, 4);
  await rows(sql`
    INSERT INTO invoice_matches (ship_order_id, shown, chosen, chosen_at)
    VALUES (${id}::uuid, ${JSON.stringify(cleanItems(shown, 4))}::jsonb, ${c.length ? JSON.stringify(c) : null}::jsonb, now())
    ON CONFLICT (ship_order_id) DO UPDATE SET shown = EXCLUDED.shown, chosen = EXCLUDED.chosen, chosen_at = now()`);
}

/** Recent packages where Todd set the shelf or search himself. */
async function shelfExamples(not: string): Promise<Example[]> {
  const list = await rows(sql`
    SELECT l.title, COALESCE(o.pitch_search->>'q', c.name) AS matched
    FROM ship_orders o
    JOIN LATERAL (SELECT title FROM ship_order_lines WHERE order_id = o.id ORDER BY price DESC NULLS LAST LIMIT 1) l ON true
    LEFT JOIN ebay_store_categories c ON c.category_id = regexp_replace(o.pitch_category_id, '^[a-z]+:', '')
    WHERE (o.pitch_search IS NOT NULL OR o.pitch_category_id IS NOT NULL) AND o.id <> ${not}::uuid AND COALESCE(o.pitch_search->>'q', c.name) IS NOT NULL
    ORDER BY o.sold_at DESC NULLS LAST LIMIT 20`).catch(() => []);
  return list.map((r) => ({ bought: String(r.title), matched: String(r.matched).replace(/"/g, "") }));
}

/** Recent packages where Todd chose the pieces himself. */
async function chosenExamples(not: string): Promise<Example[]> {
  const list = await rows(sql`
    SELECT l.title, m.chosen FROM invoice_matches m
    JOIN LATERAL (SELECT title FROM ship_order_lines WHERE order_id = m.ship_order_id ORDER BY price DESC NULLS LAST LIMIT 1) l ON true
    WHERE m.chosen IS NOT NULL AND m.ship_order_id <> ${not}::uuid
    ORDER BY m.chosen_at DESC LIMIT 10`).catch(() => []);
  return list.map((r) => ({ bought: String(r.title), matched: cleanItems(r.chosen, 4).map((p) => p.title).join(" | ") })).filter((e) => e.matched);
}
