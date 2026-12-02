// The "We buy …" line on an invoice: a package that is mostly ephemera
// points at theephemeralstate.com/we-buy (bulk old paper); a package that is
// mostly items from Alabama-flagged store categories points at
// foundinalabama.com/we-buy. Everything else gets no line. The line has the
// lowest priority on the label (lib/shop/coupon-fit.ts) and is left off
// while that site's buying switch is off.

import { db } from "@/db";
import { sql } from "drizzle-orm";
import type { PitchLine, Site } from "@/lib/shop/invoice-pitch";

export type WeBuyLine = { site: Site; text: string; url: string };

export const WE_BUY: Record<Site, WeBuyLine> = {
  tes: { site: "tes", text: "We buy old paper in bulk", url: "theephemeralstate.com/we-buy" },
  fia: { site: "fia", text: "We buy Alabama items", url: "foundinalabama.com/we-buy" },
};

/** Pure: every category that is flagged, or sits under a flagged one. */
export function flaggedSet(cats: Array<{ categoryId: string; parentCategoryId: string | null; flagged: boolean }>): Set<string> {
  const parentOf = new Map(cats.map((c) => [c.categoryId, c.parentCategoryId]));
  const flagged = new Set(cats.filter((c) => c.flagged).map((c) => c.categoryId));
  const out = new Set<string>();
  for (const c of cats) {
    let cur: string | null = c.categoryId;
    for (let hops = 0; cur != null && hops < 20; hops++) {
      if (flagged.has(cur)) {
        out.add(c.categoryId);
        break;
      }
      cur = parentOf.get(cur) ?? null;
    }
  }
  return out;
}

/** Pure: which page a package points at. "Mostly" = more than half of the
 *  lines whose store categories are known. Alabama is checked first: an
 *  Alabama postcard is an Alabama item, and that page links on to the
 *  paper one. */
export function pickWeBuy(lines: PitchLine[], tesSet: Set<string>, alabamaSet: Set<string>): Site | null {
  const known = lines.filter((l) => l.cats.length);
  if (!known.length) return null;
  const most = (set: Set<string>) => known.filter((l) => l.cats.some((c) => set.has(c))).length * 2 > known.length;
  return most(alabamaSet) ? "fia" : most(tesSet) ? "tes" : null;
}

/** Store categories flagged Alabama, with everything under them. */
export async function alabamaCategorySet(): Promise<Set<string>> {
  const res = (await db.execute(sql`SELECT category_id, parent_category_id, is_alabama_related FROM ebay_store_categories`)) as {
    rows?: Array<Record<string, unknown>>;
  };
  return flaggedSet(
    (res.rows ?? []).map((c) => ({
      categoryId: String(c.category_id),
      parentCategoryId: c.parent_category_id ? String(c.parent_category_id) : null,
      flagged: c.is_alabama_related === true,
    }))
  );
}
