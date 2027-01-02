// The Listings page's filters (SelectTools.tsx), as plain rules: which of the
// drafts on the page match, and what each menu offers. No React, no database.

import type { DraftSummary } from "@/lib/listings/drafts";
import type { SiteKey } from "@/lib/sites";

export type Filters = {
  words: string;
  status: string;
  store: string;
  kind: string;
  haul: string;
  bin: string;
  from: string;
  day: string;
  ship: string;
  needs: string;
  sure: string;
  min: string;
  max: string;
};
export const NO_FILTERS: Filters = { words: "", status: "", store: "", kind: "", haul: "", bin: "", from: "", day: "", ship: "", needs: "", sure: "", min: "", max: "" };

/** "has no value", in a menu. */
export const NONE = "__none";

export type FilterDraft = Pick<
  DraftSummary,
  | "id" | "status" | "source" | "sourceLabel" | "title" | "titleHint" | "binSku" | "price" | "createdAt" | "confidence" | "generationError"
  | "weightOz" | "shippingProfile" | "storeCategoryIds" | "haul" | "lotOf" | "fixState"
>;
/** Each draft's home store; a draft with no store category isn't in it. */
export type Stores = Record<string, SiteKey>;

/** Statuses with a "pick" box on the Listings page. */
const PICKABLE = new Set(["uploading", "ready", "review", "sent_back", "approved", "with_claude", "in_nifty", "discarded"]);
export const canPick = (d: { status: string }) => PICKABLE.has(d.status);

/** The day it was added, Central time, as 2027-01-01. The database's times
 *  are UTC, sometimes without saying so. */
export function dayOf(createdAt: string): string {
  const t = new Date(/(z|gmt.*|\d[+-]\d\d(:?\d\d)?)$/i.test(createdAt) && createdAt.length > 10 ? createdAt : `${createdAt.replace(" ", "T")}Z`);
  return Number.isNaN(t.getTime()) ? "" : t.toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
}

export const isLot = (d: FilterDraft) => !!d.lotOf || /\blots?\b/i.test(d.title ?? d.titleHint ?? "");
const fromOf = (d: FilterDraft) => d.sourceLabel || d.source;

/** What each menu reads off a draft. */
const VALUE: Record<"status" | "store" | "kind" | "haul" | "bin" | "from" | "day" | "ship", (d: FilterDraft, stores: Stores) => string> = {
  status: (d) => d.status,
  store: (d, stores) => stores[d.id] ?? NONE,
  kind: (d) => (isLot(d) ? "lot" : "single"),
  haul: (d) => d.haul || NONE,
  bin: (d) => d.binSku?.trim() || NONE,
  from: fromOf,
  day: (d) => dayOf(d.createdAt),
  ship: (d) => d.shippingProfile || NONE,
};
export type Menu = keyof typeof VALUE;
const MENUS = Object.keys(VALUE) as Menu[];

export const NEEDS: Record<string, { label: string; test: (d: FilterDraft) => boolean }> = {
  title: { label: "Not written yet", test: (d) => !d.title },
  failed: { label: "Write failed", test: (d) => !!d.generationError && d.status !== "generating" },
  bin: { label: "No bin", test: (d) => !d.binSku?.trim() },
  weight: { label: "No weight typed", test: (d) => d.weightOz == null },
  haul: { label: "No haul", test: (d) => !d.haul },
  shelf: { label: "No store category", test: (d) => !d.storeCategoryIds.length },
  ship: { label: "No shipping set", test: (d) => !d.shippingProfile },
  price: { label: "No price", test: (d) => d.price == null },
  fix: { label: "Fix requested", test: (d) => d.fixState === "open" },
  fixed: { label: "Fixed, check it", test: (d) => d.fixState === "done" },
};

export const SURE: Record<string, { label: string; test: (c: number) => boolean }> = {
  high: { label: "80% and up", test: (c) => c >= 0.8 },
  mid: { label: "60–79%", test: (c) => c >= 0.6 && c < 0.8 },
  low: { label: "Under 60%", test: (c) => c < 0.6 },
};

const money = (v: string) => {
  const n = Number(v.replace(/[$,\s]/g, ""));
  return v.trim() && Number.isFinite(n) ? n : null;
};

export function activeFilters(f: Filters): number {
  return (Object.keys(NO_FILTERS) as Array<keyof Filters>).filter((k) => f[k].trim()).length;
}

export function applyFilters<D extends FilterDraft>(drafts: D[], f: Filters, stores: Stores): D[] {
  const words = f.words.toLowerCase().split(/\s+/).filter(Boolean);
  const min = money(f.min);
  const max = money(f.max);
  return drafts.filter((d) => {
    const text = (d.title ?? d.titleHint ?? "").toLowerCase();
    if (!words.every((w) => text.includes(w))) return false;
    for (const m of MENUS) if (f[m] && VALUE[m](d, stores) !== f[m]) return false;
    if (f.needs && !NEEDS[f.needs]?.test(d)) return false;
    if (f.sure && (d.confidence == null || !SURE[f.sure]?.test(d.confidence))) return false;
    if (min != null && (d.price == null || d.price < min)) return false;
    if (max != null && (d.price == null || d.price > max)) return false;
    return true;
  });
}

/** A menu's values on this page with how many drafts have each, in page order. */
export function menuValues(drafts: FilterDraft[], menu: Menu, stores: Stores): Array<[string, number]> {
  const n = new Map<string, number>();
  for (const d of drafts) {
    const v = VALUE[menu](d, stores);
    if (v) n.set(v, (n.get(v) ?? 0) + 1);
  }
  return Array.from(n);
}
