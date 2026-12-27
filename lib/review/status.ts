// The numbers the Weekly Review (in the To-Do app) shows for FIA. Read-only:
// counts and dates, plus the names of hauls with no cost. No buyers, prices or
// messages. Hauls are only checked for "is it logged with a cost"; how many of
// a haul's items are listed or linked is deliberately left out (Todd, Dec 26).

import { sql, type SQL } from "drizzle-orm";
import { db } from "@/db";

type Row = Record<string, unknown>;
async function rows(q: SQL): Promise<Row[]> {
  const res = (await db.execute(q)) as unknown as { rows?: Row[] };
  return res.rows ?? [];
}
const n = (v: unknown) => Number(v ?? 0);
const s = (v: unknown) => (v == null ? null : String(v));

const SOLD_SYNC_KEY = "nifty_sold_sync";

/** The extension just posted a page of Nifty's Sold view. Never fails the capture. */
export async function recordSoldSync(items: number): Promise<void> {
  try {
    await db.execute(sql`
      INSERT INTO app_settings (key, value, updated_at)
      VALUES (${SOLD_SYNC_KEY}, ${JSON.stringify({ at: new Date().toISOString(), items })}::jsonb, now())
      ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`);
  } catch (err) {
    console.error("[review] could not record the Sold sync", err);
  }
}

export type ReviewStatus = {
  asOf: string;
  /** exact = recorded by the extension; otherwise the last day a batch of sold items came in. */
  soldSync: { at: string | null; exact: boolean };
  salesCheckAt: string | null;
  fullInventoryAt: string | null;
  unmatchedSales: number;
  inbox: { needsReply: number; oldestAt: string | null };
  /** eBay's "We hid some of your listings" notices, newest first, last 60 days. */
  hiddenListings: { at: string; policy: string }[];
  hauls: { missingCost: string[]; latest: string | null };
};

export async function reviewStatus(): Promise<ReviewStatus> {
  const [settings, [guess], [sales], [inbox], hidden, missing, [haul]] = await Promise.all([
    rows(sql`SELECT key, value FROM app_settings WHERE key IN (${SOLD_SYNC_KEY}, 'nifty_sold_checks', 'nifty_listed_sweeps')`),
    // Before the first recorded sync: the last day ten or more sold items were updated together.
    rows(sql`SELECT to_char(max(at), 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS at FROM (
               SELECT max(updated_at) AS at FROM items WHERE status = 'sold'
               GROUP BY date_trunc('day', updated_at) HAVING count(*) >= 10) d`),
    rows(sql`SELECT count(*)::int AS n FROM sale_events WHERE status = 'unmatched'`),
    rows(sql`SELECT count(*)::int AS n, to_char(min(last_inbound_at), 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS oldest
             FROM comms_cases WHERE state = 'needs_reply'`),
    rows(sql`SELECT to_char(COALESCE(last_inbound_at, created_at), 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS at, title
             FROM comms_cases
             WHERE kind = 'ebay_notice' AND title ILIKE 'We hid some of your listings%'
               AND COALESCE(last_inbound_at, created_at) > now() - interval '60 days'
             ORDER BY 1 DESC LIMIT 50`),
    rows(sql`SELECT name FROM acquisitions WHERE total_cost IS NULL ORDER BY acquired_on DESC NULLS FIRST LIMIT 20`),
    rows(sql`SELECT to_char(max(acquired_on), 'YYYY-MM-DD') AS latest FROM acquisitions`),
  ]);
  const setting = (key: string) => settings.find((r) => r.key === key)?.value as Record<string, unknown> | undefined;
  const recorded = s(setting(SOLD_SYNC_KEY)?.at);
  const checks = setting("nifty_sold_checks")?.checks as { at: string; complete: boolean }[] | undefined;
  const sweeps = setting("nifty_listed_sweeps")?.sweeps as { finishedAt: string; complete: boolean }[] | undefined;
  return {
    asOf: new Date().toISOString(),
    soldSync: { at: recorded ?? s(guess?.at), exact: recorded !== null },
    salesCheckAt: checks?.find((c) => c.complete)?.at ?? null,
    fullInventoryAt: sweeps?.find((c) => c.complete)?.finishedAt ?? null,
    unmatchedSales: n(sales?.n),
    inbox: { needsReply: n(inbox?.n), oldestAt: s(inbox?.oldest) },
    hiddenListings: hidden.map((r) => ({
      at: String(r.at),
      policy: String(r.title).replace(/^We hid some of your listings:?\s*/i, "").replace(/\s+policy$/i, "") || "unnamed",
    })),
    hauls: { missingCost: missing.map((r) => String(r.name)), latest: s(haul?.latest) },
  };
}
