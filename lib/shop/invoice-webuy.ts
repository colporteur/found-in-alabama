// The "We buy …" line on an invoice: a package with ephemera in it points
// at theephemeralstate.com/we-buy (bulk old paper); a package with an item
// from an Alabama-flagged store category, or going to an Alabama address,
// points at foundinalabama.com/we-buy. Everything else gets no line. The line has the
// lowest priority on the label (lib/shop/coupon-fit.ts) and is left off
// while that site's buying switch is off.

import { db } from "@/db";
import { sql } from "drizzle-orm";
import type { PitchLine, PitchSite, Site } from "@/lib/shop/invoice-pitch";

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

/** Pure: which page a package points at. Checked in this order:
 *   1. any item in an Alabama-flagged category, or an Alabama shelf Todd
 *      picked for the coupon → the Alabama page (an Alabama postcard is an
 *      Alabama item, and that page links on to the paper one);
 *   2. any item in an Ephemeral State category, or a coupon that pitches
 *      theephemeralstate.com (a TES shelf or search Todd picked, a TES
 *      website order) → the paper page;
 *   3. an Alabama ship-to address → the Alabama page;
 *   4. otherwise no line.
 *  The coupon's pitch matters because a sold item whose eBay listing has
 *  left the mirror has no known categories of its own. */
export function pickWeBuy(
  lines: PitchLine[],
  tesSet: Set<string>,
  alabamaSet: Set<string>,
  // A package pitched to Revelry & Reverence gets no "We buy" line of its
  // own yet (that page has no form); the Alabama and paper rules still apply.
  pitch?: { site: PitchSite; cat: string | null; alabamaAddress?: boolean }
): Site | null {
  const any = (set: Set<string>) => lines.some((l) => l.cats.some((c) => set.has(c)));
  if (any(alabamaSet) || (pitch?.cat && alabamaSet.has(pitch.cat))) return "fia";
  if (any(tesSet) || pitch?.site === "tes" || (pitch?.cat && tesSet.has(pitch.cat))) return "tes";
  return pitch?.alabamaAddress ? "fia" : null;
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
