// Stored resale estimates for We buy submissions (WE-BUY-4) and Todd's buying
// range. Raw SQL against buy_estimates; quiet until migration 0070 has run.
// Estimates are written through the connector and read on the submission's
// page in the admin. They never go to a seller.

import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { appSettings } from "@/db/schema";
import { CONFIDENCES, RECOMMENDATIONS, checkEstimate, cleanBuyRange, type BreakdownRow, type BuyRange, type Confidence, type EstimateInput, type Recommendation } from "./estimate-core";
import { offerForCase, type BuyOffer } from "./offers";
import { dealForCase, type Deal } from "./deal";

type R = Record<string, unknown>;
const rows = async (q: ReturnType<typeof sql>) => ((await db.execute(q)) as unknown as { rows?: R[] }).rows ?? [];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const num = (v: unknown) => (v == null || v === "" ? null : Number(v));
const iso = (v: unknown): string | null => (v == null ? null : v instanceof Date ? v.toISOString() : `${String(v).replace(" ", "T")}Z`);

const RANGE_KEY = "buyingRange";

let readyCache: boolean | null = null;
/** Has migration 0070 run? */
export async function estimatesReady(): Promise<boolean> {
  if (readyCache) return true;
  try {
    await db.execute(sql`SELECT 1 FROM buy_estimates LIMIT 1`);
    readyCache = true;
  } catch {
    return false;
  }
  return true;
}

export async function getBuyRange(): Promise<BuyRange> {
  try {
    const [row] = await db.select().from(appSettings).where(eq(appSettings.key, RANGE_KEY)).limit(1);
    return cleanBuyRange(row?.value);
  } catch {
    return cleanBuyRange(null);
  }
}

export async function saveBuyRange(raw: unknown): Promise<BuyRange> {
  const value = cleanBuyRange(raw, await getBuyRange());
  await db.insert(appSettings).values({ key: RANGE_KEY, value, updatedAt: new Date() }).onConflictDoUpdate({ target: appSettings.key, set: { value, updatedAt: new Date() } });
  return value;
}

/**
 * Postage Todd would pay on top of the price. Once the deal says who pays,
 * that decides it. Before then: the seller's price either includes shipping
 * or it doesn't, and a seller who only asked for an offer is assumed to get
 * a prepaid label, which is Todd's usual way.
 */
export function shippingTodd(o: Pick<BuyOffer, "askingPrice" | "shippingIncluded" | "shipEstimate">, d: Pick<Deal, "shippingPayer" | "shippingCost"> | null): number {
  const est = Number(o.shipEstimate ?? 0) || 0;
  if (d?.shippingPayer === "seller" || d?.shippingPayer === "none") return 0;
  if (d?.shippingPayer === "todd") return Number(d.shippingCost ?? 0) || est;
  if (o.askingPrice && o.shippingIncluded) return 0;
  return est;
}

export type StoredEstimate = {
  id: string;
  resaleLow: number;
  resaleHigh: number;
  confidence: Confidence;
  recommendation: Recommendation;
  buyPrice: number | null;
  shippingAssumed: number;
  minPct: number;
  maxPct: number;
  summary: string;
  breakdown: BreakdownRow[];
  createdBy: string | null;
  createdAt: string | null;
};

function toEstimate(r: R): StoredEstimate {
  const b = typeof r.breakdown === "string" ? JSON.parse(r.breakdown) : r.breakdown;
  return {
    id: String(r.id),
    resaleLow: Number(r.resale_low),
    resaleHigh: Number(r.resale_high),
    confidence: (CONFIDENCES as readonly string[]).includes(String(r.confidence)) ? (r.confidence as Confidence) : "low",
    recommendation: (RECOMMENDATIONS as readonly string[]).includes(String(r.recommendation)) ? (r.recommendation as Recommendation) : "needs_look",
    buyPrice: num(r.buy_price),
    shippingAssumed: num(r.shipping_assumed) ?? 0,
    minPct: Number(r.min_pct),
    maxPct: Number(r.max_pct),
    summary: String(r.summary ?? ""),
    breakdown: Array.isArray(b) ? (b as BreakdownRow[]) : [],
    createdBy: r.created_by == null ? null : String(r.created_by),
    createdAt: iso(r.created_at),
  };
}

/** The newest estimate on a submission, and how many came before it. */
export async function estimateForOffer(offerId: string): Promise<{ latest: StoredEstimate; earlier: number } | null> {
  if (!UUID.test(offerId) || !(await estimatesReady())) return null;
  const res = await rows(sql`SELECT *, count(*) OVER () AS total FROM buy_estimates WHERE offer_id = ${offerId}::uuid ORDER BY created_at DESC LIMIT 1`);
  return res[0] ? { latest: toEstimate(res[0]), earlier: Number(res[0].total) - 1 } : null;
}

export type SaveResult = { ok: true; estimate: StoredEstimate; allIn: number | null; pctOfMid: number | null; ceiling: number; notes: string[] } | { ok: false; error: string };

/** Check an estimate against Todd's range and keep it on the submission. Earlier estimates are kept too. */
export async function saveEstimate(caseId: string, input: EstimateInput, who: string): Promise<SaveResult> {
  if (!(await estimatesReady())) return { ok: false, error: "Estimates can't be saved yet: migration 0070 hasn't been run on the site's database (npm run db:migrate)." };
  const offer = await offerForCase(caseId);
  if (!offer) return { ok: false, error: "That case isn't a We buy submission." };
  const deal = await dealForCase(caseId).catch(() => null);
  const range = await getBuyRange();
  const checked = checkEstimate(input, { asking: offer.askingPrice ? Number(offer.askingPrice) : null, shippingTodd: shippingTodd(offer, deal), range });
  if (!checked.ok) return checked;
  const v = checked.value;
  const [row] = await rows(sql`
    INSERT INTO buy_estimates (offer_id, resale_low, resale_high, confidence, recommendation, buy_price, shipping_assumed, min_pct, max_pct, summary, breakdown, created_by)
    VALUES (${offer.id}::uuid, ${v.resaleLow}, ${v.resaleHigh}, ${v.confidence}, ${v.recommendation}, ${v.buyPrice}, ${v.shippingAssumed}, ${range.minPct}, ${range.maxPct}, ${v.summary}, ${JSON.stringify(v.breakdown)}::jsonb, ${who})
    RETURNING *`);
  if (!row) return { ok: false, error: "The estimate didn't save." };
  return { ok: true, estimate: toEstimate(row), allIn: v.allIn, pctOfMid: v.pctOfMid, ceiling: v.ceiling, notes: v.notes };
}
