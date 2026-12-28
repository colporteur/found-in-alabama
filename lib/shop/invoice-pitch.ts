// Invoice pitch (COUPON-2): which site a package's buyer is most likely to
// come back to (FIA or TES), and a stock line for the bottom of the invoice
// ("theephemeralstate.com has over 4,300 postcards in stock today") with a
// link (QR code) to that shelf.
//
// Site: website orders know theirs. A marketplace order goes by its most
// expensive item's store categories — a category flagged Ephemeral State
// (or under one) means TES, anything else FIA. Codes work on either site;
// only the prefix follows the pitch.
//
// Stock line: start at that item's category (or its parent, when the
// category is set to "parent" on the Store categories page), count the
// in-stock items in it and its subcategories on that site, and climb to the
// parent until the count reaches the minimum (coupon settings); failing
// that, the whole store's count. Counts are live, so a reprint shows today's.

import { db } from "@/db";
import { sql } from "drizzle-orm";
import { tesQualifyingSet } from "@/lib/tes/selection";

type Row = Record<string, unknown>;
async function rows(q: ReturnType<typeof sql>): Promise<Row[]> {
  const res = (await db.execute(q)) as { rows?: Row[] };
  return res.rows ?? [];
}

export type Site = "fia" | "tes";
/** A store an invoice can pitch. Revelry & Reverence ("rnr") joins once it
 *  is live (SITES.rnr.live in lib/sites.ts); saved searches and the "We
 *  buy" line still know only the two older stores (Site). */
export type PitchSite = Site | "rnr";
export const SITE_DOMAIN: Record<PitchSite, string> = {
  fia: "foundinalabama.com",
  tes: "theephemeralstate.com",
  rnr: "revelryandreverence.com",
};
export const SITE_TAG: Record<PitchSite, string> = { fia: "FIA", tes: "TES", rnr: "R&R" };

/** What the planner needs to know about Revelry & Reverence. Null while
 *  that store is not live, which leaves every pitch exactly as before. */
export type RnrPitch = {
  /** Categories whose items are in the R&R store. */
  set: Set<string>;
  /** True when an item with these categories has R&R as its home site. */
  isHome: (cats: string[]) => boolean;
};

export type PitchCat = {
  categoryId: string;
  parentCategoryId: string | null;
  name: string;
  isEphemeralState: boolean;
  invoiceLabel: string | null;
  invoiceCountLevel: "self" | "parent";
  /** A catch-all (Other / New Arrivals / placeholder): never named on an invoice. */
  catchAll?: boolean;
};
export type StockItem = { cats: string[] };
export type PitchLine = { price: number | null; cats: string[] };

export type Pitch = {
  site: PitchSite;
  count: number;
  /** The shelf counted; null = the whole store. */
  categoryId: string | null;
  text: string;
  url: string;
};

const decode = (s: string) =>
  s.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").trim();

/** Pure: which site to pitch. */
export function pickSite(
  venue: string,
  lines: PitchLine[],
  tesSet: Set<string>,
  rnr?: RnrPitch | null
): { site: PitchSite; cat: string | null } {
  const best = [...lines].filter((l) => l.cats.length).sort((a, b) => (b.price ?? 0) - (a.price ?? 0))[0];
  if (rnr) {
    const rnrCat = best ? best.cats.find((c) => rnr.set.has(c)) ?? null : null;
    // An R&R website order pitches R&R; so does a marketplace package whose
    // priciest item lives there (a gospel LP, a hymnal).
    if (venue === "rnr") return { site: "rnr", cat: rnrCat };
    if (venue !== "tes" && venue !== "fia" && best && rnr.isHome(best.cats)) return { site: "rnr", cat: rnrCat };
  }
  if (venue === "tes" || venue === "fia") {
    const cat = best ? (venue === "tes" ? best.cats.find((c) => tesSet.has(c)) ?? null : best.cats[0]) : null;
    return { site: venue, cat };
  }
  if (!best) return { site: "fia", cat: null };
  const tesCat = best.cats.find((c) => tesSet.has(c));
  return tesCat ? { site: "tes", cat: tesCat } : { site: "fia", cat: best.cats[0] };
}

/** Pure: "over 4,300" style numbers — exact under 100, then rounded down. */
export function stockNumber(n: number): string {
  const step = n < 100 ? 1 : n < 1000 ? 10 : n < 10000 ? 100 : 1000;
  const floor = Math.floor(n / step) * step;
  return `${floor < n ? "over " : ""}${floor.toLocaleString("en-US")}`;
}

/** Pure: the counter for one site — in-stock items per category subtree. */
export function makeCounter(cats: PitchCat[], items: StockItem[], site: PitchSite, tesSet: Set<string>, rnrSet?: Set<string>) {
  const parent = new Map(cats.map((c) => [c.categoryId, c.parentCategoryId]));
  const pool =
    site === "tes"
      ? items.filter((i) => i.cats.some((c) => tesSet.has(c)))
      : site === "rnr"
      ? items.filter((i) => i.cats.some((c) => rnrSet?.has(c)))
      : items;
  // Every ancestor of each item's categories gets the item (once).
  const counts = new Map<string, number>();
  for (const it of pool) {
    const seen = new Set<string>();
    for (const c of it.cats) {
      let cur: string | null = c;
      let hops = 0;
      while (cur && hops < 20 && !seen.has(cur)) {
        seen.add(cur);
        cur = parent.get(cur) ?? null;
        hops++;
      }
    }
    for (const c of seen) counts.set(c, (counts.get(c) ?? 0) + 1);
  }
  return { total: pool.length, of: (id: string) => counts.get(id) ?? 0 };
}

/** Pure: choose the shelf and write the line. */
export function choosePitch(opts: {
  site: PitchSite;
  startCat: string | null;
  cats: PitchCat[];
  counter: { total: number; of: (id: string) => number };
  tesSet: Set<string>;
  /** Needed only when site is "rnr". */
  rnrSet?: Set<string>;
  min: number;
  slugOf: (site: PitchSite, id: string) => string | null;
  code?: string | null;
  /** Todd picked this shelf on the Ship page: use it as is (no parent
   *  setting, no minimum) — or the whole store when startCat is null. */
  exact?: boolean;
}): Pitch {
  const { site, cats, counter, tesSet, min } = opts;
  const byId = new Map(cats.map((c) => [c.categoryId, c]));
  const onSite = (id: string) => site === "fia" || (site === "rnr" ? opts.rnrSet?.has(id) === true : tesSet.has(id));
  let cur: string | null = opts.startCat && byId.has(opts.startCat) ? opts.startCat : null;
  if (opts.exact) {
    const pick = cur && onSite(cur) && counter.of(cur) > 0 ? byId.get(cur)! : null;
    return pitchText(site, pick, counter, opts.slugOf, opts.code);
  }
  if (cur && byId.get(cur)!.invoiceCountLevel === "parent") {
    const p = byId.get(cur)!.parentCategoryId;
    if (p && byId.has(p) && onSite(p)) cur = p;
  }
  let chosen: PitchCat | null = null;
  for (let hops = 0; cur && hops < 20 && onSite(cur); hops++) {
    if (!byId.get(cur)?.catchAll && counter.of(cur) >= min) {
      chosen = byId.get(cur)!;
      break;
    }
    cur = byId.get(cur)?.parentCategoryId ?? null;
  }
  return pitchText(site, chosen, counter, opts.slugOf, opts.code);
}

function pitchText(
  site: PitchSite,
  chosen: PitchCat | null,
  counter: { total: number; of: (id: string) => number },
  slugOf: (site: PitchSite, id: string) => string | null,
  code?: string | null
): Pitch {
  const domain = SITE_DOMAIN[site];
  const q = code ? `?code=${encodeURIComponent(code)}` : "";
  if (!chosen) {
    const count = counter.total;
    return { site, count, categoryId: null, text: `${domain} has ${stockNumber(count)} items in stock today`, url: `https://${domain}/${q}` };
  }
  const count = counter.of(chosen.categoryId);
  const label = chosen.invoiceLabel?.trim();
  const text = label
    ? `${domain} has ${stockNumber(count)} ${label} in stock today`
    : `${domain} has ${stockNumber(count)} items in ${decode(chosen.name)} in stock today`;
  const slug = slugOf(site, chosen.categoryId);
  return { site, count, categoryId: chosen.categoryId, text, url: `https://${domain}/${slug ? `shop/${slug}` : ""}${q}` };
}

// ─── loading ────────────────────────────────────────────────────────────────

export type PitchContext = {
  cats: PitchCat[];
  tesSet: Set<string>;
  /** Revelry & Reverence, once live; null before (nothing pitches it). */
  rnr: RnrPitch | null;
  counters: Record<PitchSite, ReturnType<typeof makeCounter>>;
  slugOf: (site: PitchSite, id: string) => string | null;
};

export async function loadPitchContext(): Promise<PitchContext> {
  const hasCols = (await rows(sql`
    SELECT count(*)::int AS n FROM information_schema.columns
    WHERE table_name = 'ebay_store_categories' AND column_name IN ('invoice_label', 'invoice_count_level')`))[0];
  const withCols = Number(hasCols?.n ?? 0) === 2;
  const catRows = await rows(
    withCols
      ? sql`SELECT category_id, parent_category_id, name, is_ephemeral_state, is_other_bucket, invoice_label, invoice_count_level FROM ebay_store_categories`
      : sql`SELECT category_id, parent_category_id, name, is_ephemeral_state, is_other_bucket FROM ebay_store_categories`
  );
  const cats: PitchCat[] = catRows.map((c) => ({
    categoryId: String(c.category_id),
    parentCategoryId: c.parent_category_id ? String(c.parent_category_id) : null,
    name: String(c.name),
    isEphemeralState: c.is_ephemeral_state === true,
    invoiceLabel: (c.invoice_label as string | null) ?? null,
    invoiceCountLevel: c.invoice_count_level === "parent" ? "parent" : "self",
    catchAll: c.is_other_bucket === true || /^(other|new arrivals|placeholder category)$/i.test(decode(String(c.name))),
  }));
  const tesSet = tesQualifyingSet(cats);
  const itemRows = await rows(sql`
    SELECT store_category_1_id AS c1, store_category_2_id AS c2 FROM ebay_listings WHERE quantity > 0`);
  const items: StockItem[] = itemRows.map((r) => ({ cats: [r.c1, r.c2].filter(Boolean).map(String) }));
  // Shelf pages (only categories with their own in-stock items have one).
  const { getStorefrontCategories } = await import("@/lib/ebay/storefront");
  const [fiaShelves, tesShelves] = await Promise.all([
    getStorefrontCategories({ segment: "fia" }).catch(() => []),
    getStorefrontCategories({ segment: "tes" }).catch(() => []),
  ]);
  const slugMap = (list: Array<{ categoryId: string; categoryIds?: string[]; slug: string; isNewArrivals: boolean }>) => {
    const m = new Map<string, string>();
    for (const s of list) {
      if (s.isNewArrivals) continue;
      for (const id of [s.categoryId, ...(s.categoryIds ?? [])]) if (!m.has(id)) m.set(id, s.slug);
    }
    return m;
  };
  // Revelry & Reverence: only once the store is live. Its shelf pages use
  // their own slugs (lib/rnr/storefront), not the eBay category slugs.
  let rnr: RnrPitch | null = null;
  const rnrSlugs = new Map<string, string>();
  const { SITES, siteSets, placeItem } = await import("@/lib/sites");
  if (SITES.rnr.live) {
    try {
      const flagRows = await rows(sql`
        SELECT category_id, parent_category_id, is_ephemeral_state, is_revelry_reverence, rnr_link_out, home_site
        FROM ebay_store_categories`);
      const sets = siteSets(
        flagRows.map((c) => ({
          categoryId: String(c.category_id),
          parentCategoryId: c.parent_category_id ? String(c.parent_category_id) : null,
          isEphemeralState: c.is_ephemeral_state === true,
          isRevelryReverence: c.is_revelry_reverence === true,
          rnrLinkOut: c.rnr_link_out === true,
          homeSite: (c.home_site as string | null) ?? null,
        }))
      );
      rnr = { set: sets.rnr, isHome: (cs) => placeItem({ cats: cs }, sets).home === "rnr" };
      const { getRnrShelves } = await import("@/lib/rnr/storefront");
      for (const shelf of await getRnrShelves()) {
        if (shelf.linkOnly) continue;
        for (const id of shelf.categoryIds) rnrSlugs.set(id, shelf.slug);
        for (const child of shelf.children) rnrSlugs.set(child.categoryId, child.slug);
      }
    } catch (err) {
      console.error("[invoice-pitch] R&R context failed; pitching the two older stores only", err);
      rnr = null;
    }
  }
  const slugs = { fia: slugMap(fiaShelves), tes: slugMap(tesShelves), rnr: rnrSlugs };
  return {
    cats,
    tesSet,
    rnr,
    counters: {
      fia: makeCounter(cats, items, "fia", tesSet),
      tes: makeCounter(cats, items, "tes", tesSet),
      rnr: makeCounter(cats, items, "rnr", tesSet, rnr?.set ?? new Set()),
    },
    slugOf: (site, id) => slugs[site].get(id) ?? null,
  };
}

/** Each package's lines with their store categories (from the eBay mirror). */
export async function orderLines(orderIds: string[]): Promise<Map<string, PitchLine[]>> {
  const out = new Map<string, PitchLine[]>();
  if (!orderIds.length) return out;
  const list = await rows(sql`
    SELECT l.order_id, l.price, el.store_category_1_id AS c1, el.store_category_2_id AS c2
    FROM ship_order_lines l
    LEFT JOIN sale_events e ON e.id = l.sale_event_id
    LEFT JOIN registry_items r ON r.id = l.registry_item_id
    LEFT JOIN ebay_listings el ON el.item_id = COALESCE(e.ebay_item_id, r.primary_ebay_item_id)
    WHERE l.order_id IN (${sql.join(orderIds.map((id) => sql`${id}::uuid`), sql`, `)})`);
  for (const r of list) {
    const k = String(r.order_id);
    const arr = out.get(k) ?? [];
    arr.push({ price: r.price == null ? null : Number(r.price), cats: [r.c1, r.c2].filter(Boolean).map(String) });
    out.set(k, arr);
  }
  return out;
}

// ─── Todd's pick on the Ship page (COUPON-2b) ───────────────────────────────

/** Pure: the site and starting shelf for a package — automatic, or the
 *  shelf Todd picked ("store" = the whole store). A picked shelf flagged
 *  Ephemeral State pitches TES; any other pitches FIA. */
export function planPitch(
  venue: string,
  lines: PitchLine[],
  choice: string | null | undefined,
  tesSet: Set<string>,
  /** COUPON-3: an Alabama address — pitch foundinalabama.com (FIA… code),
   *  same starting shelf (FIA counts every listing). A pick still wins. */
  alabama = false,
  /** Revelry & Reverence, once live (PitchContext.rnr). */
  rnr?: RnrPitch | null
): { site: PitchSite; cat: string | null; exact: boolean } {
  const auto = pickSite(venue, lines, tesSet, rnr);
  if (!choice) return { ...auto, site: alabama ? "fia" : auto.site, exact: false };
  if (choice === "store") return { site: auto.site, cat: null, exact: true };
  // "fia:<id>" / "tes:<id>" / "rnr:<id>": the shelf counted on that site (a
  // TES shelf like Postcards can be pitched for foundinalabama.com too).
  const m = /^(fia|tes|rnr):(.+)$/.exec(choice);
  if (m) {
    const site: PitchSite =
      m[1] === "tes" && tesSet.has(m[2]) ? "tes" : m[1] === "rnr" && rnr?.set.has(m[2]) ? "rnr" : "fia";
    return { site, cat: m[2], exact: true };
  }
  return { site: tesSet.has(choice) ? "tes" : "fia", cat: choice, exact: true };
}

export type ShelfChoice = { value: string; label: string };

/** Pure: menu entries for one shelf. A shelf with subshelves says so and
 *  counts all of them; a TES shelf is offered for TES and, as "fia:<id>",
 *  for foundinalabama.com (which counts every listing on it). */
export function shelfOptions(
  ctx: Pick<PitchContext, "cats" | "tesSet" | "counters"> & { rnr?: RnrPitch | null },
  id: string,
  hasKids: boolean
): ShelfChoice[] {
  const all = hasKids ? " — all subshelves" : "";
  // An R&R shelf is also offered for revelryandreverence.com, once live.
  const forRnr: ShelfChoice[] = ctx.rnr?.set.has(id)
    ? [{ value: `rnr:${id}`, label: `${shelfLabel(ctx, id, ctx.counters.rnr.of(id))}${all} · R&R` }]
    : [];
  if (ctx.tesSet.has(id)) {
    return [
      { value: id, label: `${shelfLabel(ctx, id, ctx.counters.tes.of(id))}${all} · TES` },
      { value: `fia:${id}`, label: `${shelfLabel(ctx, id, ctx.counters.fia.of(id))}${all} · FIA` },
      ...forRnr,
    ];
  }
  return [{ value: id, label: `${shelfLabel(ctx, id, ctx.counters.fia.of(id))}${all}${forRnr.length ? " · FIA" : ""}` }, ...forRnr];
}

/** Pure: shelf labels "Parent › Child (1,234)" for a site's counts. */
export function shelfLabel(ctx: Pick<PitchContext, "cats">, id: string, count: number): string {
  const byId = new Map(ctx.cats.map((c) => [c.categoryId, c]));
  const names: string[] = [];
  let cur: string | null = id;
  for (let hops = 0; cur && hops < 6; hops++) {
    const c = byId.get(cur);
    if (!c) break;
    names.unshift(decode(c.name));
    cur = c.parentCategoryId;
  }
  return `${names.join(" › ") || id} (${count.toLocaleString("en-US")})`;
}

/** For the Ship page: per package, what "Automatic" would print and the
 *  shelves its items sit on; plus every shelf (for "another shelf"). */
export async function shelfChoices(
  orders: Array<{ id: string; venue: string; pitchCategoryId?: string | null }>,
  min: number,
  alabama: Set<string> = new Set(),
  /** Already loaded by the caller (the invoice screen). */
  loaded?: { ctx: PitchContext; lines: Map<string, PitchLine[]> }
): Promise<{ perOrder: Record<string, { auto: string; site: PitchSite; options: ShelfChoice[] }>; all: ShelfChoice[] }> {
  const perOrder: Record<string, { auto: string; site: PitchSite; options: ShelfChoice[] }> = {};
  if (!orders.length) return { perOrder, all: [] };
  const ctx = loaded?.ctx ?? (await loadPitchContext());
  const lines = loaded?.lines ?? (await orderLines(orders.map((o) => o.id)));
  for (const o of orders) {
    const ls = lines.get(o.id) ?? [];
    const plan = planPitch(o.venue, ls, null, ctx.tesSet, alabama.has(o.id), ctx.rnr);
    const p = choosePitch({ site: plan.site, startCat: plan.cat, cats: ctx.cats, counter: ctx.counters[plan.site], tesSet: ctx.tesSet, rnrSet: ctx.rnr?.set, min, slugOf: ctx.slugOf });
    const autoLabel = p.categoryId ? shelfLabel(ctx, p.categoryId, p.count) : `whole store (${p.count.toLocaleString("en-US")})`;
    const seen = new Set<string>();
    const options: ShelfChoice[] = [];
    const parentOf = new Map(ctx.cats.map((c) => [c.categoryId, c.parentCategoryId]));
    const kids = new Set(ctx.cats.map((c) => c.parentCategoryId).filter(Boolean) as string[]);
    const add = (c: string) => {
      if (seen.has(c)) return;
      seen.add(c);
      options.push(...shelfOptions(ctx, c, kids.has(c)));
    };
    for (const l of [...ls].sort((a, b) => (b.price ?? 0) - (a.price ?? 0))) {
      for (const c of l.cats) {
        add(c);
        // …and the shelves above it ("all Postcards", not just one subshelf).
        let p = parentOf.get(c) ?? null;
        for (let hops = 0; p && hops < 6; hops++) {
          add(p);
          p = parentOf.get(p) ?? null;
        }
      }
    }
    perOrder[o.id] = { auto: `${SITE_TAG[p.site]}: ${autoLabel}${alabama.has(o.id) ? " · Alabama buyer" : ""}`, site: p.site, options };
  }
  const parents = new Set(ctx.cats.map((c) => c.parentCategoryId).filter(Boolean) as string[]);
  const all = ctx.cats
    .filter((c) => !c.catchAll && ctx.counters.fia.of(c.categoryId) > 0)
    .flatMap((c) => shelfOptions(ctx, c.categoryId, parents.has(c.categoryId)))
    .sort((a, b) => a.label.localeCompare(b.label));
  return { perOrder, all };
}
