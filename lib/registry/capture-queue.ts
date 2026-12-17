// Auto-capture queue (Dec 17 2026, extension 1.14.0).
//
// Every listing FIA sends to Nifty already carries its journal haul slug in
// Nifty's Private Notes, but FIA only learns an item's Mercari / Poshmark /
// Depop / Whatnot listings (and puts it on its journal page) when the Nifty
// capture reads it back. Until now that meant Todd running "Sync ALL pages"
// on the Listed view after each batch.
//
// This queue lists the items FIA sent to Nifty that the capture hasn't read
// yet, or has read only once and too early (some venues missing). The
// extension's background check finds them in Nifty's Listed view (read-only)
// and posts them to /api/admin/items/capture, the same endpoint the manual
// sync uses. Reads FIA's own tables only.

import { db } from "@/db";
import { sql } from "drizzle-orm";

import { needsCapture, QUEUE_DAYS, type CaptureState } from "./capture-queue-core";

export { QUEUE_DAYS };

export type CaptureQueueItem = {
  niftyId: string;
  draftId: string;
  title: string;
  sentAt: string | null;
  /** "new" = never captured; "recheck" = captured once, venues missing. */
  reason: "new" | "recheck";
};

type Row = Record<string, unknown>;

export async function captureQueue(limit = 200): Promise<CaptureQueueItem[]> {
  const res = (await db.execute(sql`
    SELECT d.id AS draft_id, d.nifty_item_id, d.title, d.nifty_sent_at,
           (i.id IS NOT NULL) AS captured, (i.status = 'sold') AS sold,
           (SELECT count(*) FROM jsonb_object_keys(COALESCE(i.marketplace_urls, '{}'::jsonb)))::int AS venues,
           COALESCE(extract(epoch FROM (now() AT TIME ZONE 'UTC') - i.captured_at) / 60, 0)::float AS since_first_min,
           COALESCE(extract(epoch FROM i.updated_at - i.captured_at) / 60, 0)::float AS recaptured_after_min
    FROM listing_drafts d
    LEFT JOIN items i ON i.nifty_id = d.nifty_item_id
    WHERE d.nifty_item_id IS NOT NULL
      AND d.status IN ('in_nifty', 'published')
      AND d.nifty_sent_at > now() - make_interval(days => ${QUEUE_DAYS})
      AND (i.id IS NULL OR i.status <> 'sold')
    ORDER BY d.nifty_sent_at DESC
    LIMIT 2000`)) as { rows?: Row[] };
  const out: CaptureQueueItem[] = [];
  for (const r of res.rows ?? []) {
    const state: CaptureState = {
      captured: r.captured === true,
      sold: r.sold === true,
      venues: Number(r.venues ?? 0),
      sinceFirstMin: Number(r.since_first_min ?? 0),
      recapturedAfterMin: Number(r.recaptured_after_min ?? 0),
    };
    if (!needsCapture(state)) continue;
    out.push({
      niftyId: String(r.nifty_item_id),
      draftId: String(r.draft_id),
      title: String(r.title ?? "").slice(0, 80),
      sentAt: r.nifty_sent_at ? new Date(r.nifty_sent_at as string).toISOString() : null,
      reason: state.captured ? "recheck" : "new",
    });
    if (out.length >= limit) break;
  }
  return out;
}
