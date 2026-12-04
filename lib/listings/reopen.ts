// Reopen a listed lot (LOT-REOPEN): Todd lists a lot, then finds a piece
// that should have been in it. From the listing's row in Nifty (a small
// button the FIA extension adds) the published draft is put back into the
// open-lot state (lib/listings/open-lots.ts). He adds the missing piece's
// photos on the draft page; the lot goes to Claude to rewrite for every
// piece; and when he approves the rewrite, the extension EDITS THE SAME
// Nifty item (inventory.editItem), so Nifty updates the live listing on every
// venue. Nothing is delisted and no second listing is made.
//
// While reopened the listing stays live exactly as it was. Cancelling puts
// the draft back to "published" untouched.

import { db } from "@/db";
import { sql } from "drizzle-orm";
import { folderLotOf } from "./folder-lot";
import { OPEN_STATUS, type LotOpenMeta } from "./open-lots";
import type { LotMeta } from "./lots";

type Row = Record<string, unknown>;
async function rows(q: ReturnType<typeof sql>): Promise<Row[]> {
  const res = (await db.execute(q)) as { rows?: Row[] };
  return res.rows ?? [];
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Listed (or sitting in Nifty as a draft): what can be reopened. */
export const REOPENABLE = ["published", "in_nifty"];

export type ReopenMeta = {
  at: string;
  by: string;
  niftyItemId: string;
  prevStatus: string;
  /** The draft wasn't a lot: a one-piece lot was made for it (undone on cancel). */
  madeLot?: boolean;
  /** How the listing read before, for the record. */
  before: { title: string | null; price: number | null; pieces: number };
};

export function reopenOf(meta: unknown): ReopenMeta | null {
  const r = meta && typeof meta === "object" ? ((meta as Record<string, unknown>).reopen as ReopenMeta | undefined) : undefined;
  return r && typeof r.niftyItemId === "string" ? r : null;
}

/** Pure: which draft a reference points at. `prefix` is the "FIA 1a2b3c4d"
 *  the Nifty private notes carry (the first 8 characters of the draft id). */
export type ReopenRef = { draftId?: string; prefix?: string; niftyId?: string; title?: string; sku?: string | null };
export function parseReopenRef(b: { draftId?: unknown; draftPrefix?: unknown; niftyId?: unknown; title?: unknown; sku?: unknown }): ReopenRef | null {
  const id = String(b.draftId ?? "").trim().toLowerCase();
  if (UUID.test(id)) return { draftId: id };
  const nid = String(b.niftyId ?? "").trim().toLowerCase();
  if (UUID.test(nid)) return { niftyId: nid };
  const p = String(b.draftPrefix ?? "").trim().toLowerCase();
  if (/^[0-9a-f]{8}$/.test(p)) return { prefix: p };
  // No FIA id on the row (Todd replaced the private notes with the haul
  // slug by hand): go by the listing's title, and its bin when two match.
  const title = String(b.title ?? "").replace(/\s+/g, " ").trim();
  if (title.length >= 10 && title.length <= 120) {
    const sku = String(b.sku ?? "").trim().slice(0, 60);
    return { title, sku: sku || null };
  }
  return null;
}

export type ReopenResult = { draftId: string; title: string; pieces: number; already: boolean };

export async function reopenListing(ref: ReopenRef, who: string): Promise<ReopenResult> {
  const where = ref.draftId
    ? sql`d.id = ${ref.draftId}::uuid`
    : ref.niftyId
      ? sql`d.nifty_item_id = ${ref.niftyId}`
      : ref.prefix
        ? sql`d.id::text LIKE ${ref.prefix + "%"} AND d.nifty_item_id IS NOT NULL`
        : ref.title
          ? sql`lower(regexp_replace(trim(d.title), '\\s+', ' ', 'g')) = ${ref.title.toLowerCase()} AND d.nifty_item_id IS NOT NULL
                AND (d.status IN ('published', 'in_nifty') OR d.ai_meta ? 'reopen')`
          : null;
  if (!where) throw new Error("Which listing? (no draft or Nifty id given)");
  const found = await rows(sql`
    SELECT d.id, d.status, d.title, d.title_hint, d.bin_sku, d.price, d.nifty_item_id, d.ai_meta, d.registry_item_id,
           (SELECT r.status FROM registry_items r WHERE r.id = d.registry_item_id) AS registry_status
    FROM listing_drafts d WHERE ${where} AND d.status <> 'discarded' ORDER BY d.created_at DESC LIMIT 3`);
  if (!found.length) throw new Error("FIA has no draft for that listing (only listings FIA wrote can be reopened).");
  // Two listings with the same title: the bin settles it, if it can.
  const sameBin = ref.title && ref.sku && found.length > 1 ? found.filter((r) => String(r.bin_sku ?? "").toLowerCase() === ref.sku!.toLowerCase()) : found;
  if (sameBin.length !== 1) throw new Error("More than one FIA draft matches that listing; open it from the Listings page instead.");
  const d = sameBin[0];
  const id = String(d.id);
  const meta = (d.ai_meta ?? {}) as Record<string, unknown>;
  const title = String(d.title ?? d.title_hint ?? "Listing");
  const lot0 = meta.lot as LotMeta | undefined;

  // Pressed twice, or already on its way: just take him back to it.
  if (reopenOf(meta)) return { draftId: id, title, pieces: lot0?.parts?.length ?? 1, already: true };

  const st = String(d.status);
  if (!REOPENABLE.includes(st)) throw new Error(`Only a listed draft can be reopened (this one is "${st.replace("_", " ")}").`);
  if (!d.nifty_item_id) throw new Error("This listing wasn't sent to Nifty by FIA, so FIA can't update it there.");
  if (String(d.registry_status ?? "") === "sold") throw new Error("This item has sold; there's nothing to add to.");
  if (folderLotOf(meta)) throw new Error("This is a whole-folder lot (one grid of many pieces); adding to those isn't built yet.");

  let lot = lot0;
  let madeLot = false;
  if (!lot?.parts?.length) {
    // A single listing becomes the first piece of a lot.
    const photos = await rows(sql`
      SELECT id, position FROM draft_photos WHERE draft_id = ${id}::uuid AND uploaded_at IS NOT NULL ORDER BY position`);
    if (!photos.length) throw new Error("This draft has no photos in FIA.");
    lot = {
      parts: [{ draftId: id, title: (d.title as string | null) ?? null, bin: (d.bin_sku as string | null) ?? null, photos: photos.map((p) => ({ id: String(p.id), position: Number(p.position) })) }],
      coverPhotoId: null,
      combinedAt: new Date().toISOString(),
      combinedBy: who,
      reason: "Reopened after listing to add a piece",
    };
    madeLot = true;
  }
  const at = new Date().toISOString();
  const open: LotOpenMeta = { since: at, by: who, prevStatus: st };
  const reopen: ReopenMeta = {
    at,
    by: who,
    niftyItemId: String(d.nifty_item_id),
    prevStatus: st,
    ...(madeLot ? { madeLot: true } : {}),
    before: { title: (d.title as string | null) ?? null, price: d.price == null ? null : Number(d.price), pieces: lot.parts.length },
  };
  const done = await rows(sql`
    UPDATE listing_drafts SET status = ${OPEN_STATUS}, updated_at = now(),
      ai_meta = COALESCE(ai_meta, '{}'::jsonb) || ${JSON.stringify({ lot, lotOpen: open, reopen })}::jsonb
    WHERE id = ${id}::uuid AND status = ${st} RETURNING id`);
  if (!done.length) throw new Error("That draft changed just now; try again.");
  return { draftId: id, title, pieces: lot.parts.length, already: false };
}

/** Cancel before anything was added: the draft is "published" again, as it was. */
export async function cancelReopen(id: string): Promise<{ status: string }> {
  if (!UUID.test(id)) throw new Error("Bad id");
  const [d] = await rows(sql`SELECT status, ai_meta FROM listing_drafts WHERE id = ${id}::uuid`);
  if (!d) throw new Error("No such draft");
  const meta = (d.ai_meta ?? {}) as Record<string, unknown>;
  const re = reopenOf(meta);
  if (!re) throw new Error("This draft isn't a reopened listing.");
  if (String(d.status) !== OPEN_STATUS)
    throw new Error("A piece has already been added. Approve the rewrite to update the listing, or edit it back by hand.");
  const status = REOPENABLE.includes(re.prevStatus) ? re.prevStatus : "published";
  await db.execute(sql`
    UPDATE listing_drafts SET status = ${status}, updated_at = now(),
      ai_meta = ${re.madeLot ? sql`((COALESCE(ai_meta, '{}'::jsonb) - 'lotOpen') - 'reopen') - 'lot'` : sql`(COALESCE(ai_meta, '{}'::jsonb) - 'lotOpen') - 'reopen'`}
    WHERE id = ${id}::uuid`);
  return { status };
}

/** What the extension reports after editing the Nifty item for an approved
 *  reopened draft. Success → the draft is "published" again. */
export async function recordNiftyEdit(
  draftId: string,
  r: { ok: boolean; warnings?: string[]; error?: string | null; venues?: Record<string, string> | null }
): Promise<{ ok: boolean; error?: string }> {
  if (!UUID.test(draftId)) return { ok: false, error: "Bad id" };
  const warnings = (r.warnings ?? []).map((w) => String(w).slice(0, 300)).slice(0, 40);
  if (!r.ok) {
    const msg = String(r.error ?? "The Nifty edit failed").slice(0, 1500);
    await db.execute(sql`
      UPDATE listing_drafts SET nifty_error = ${msg}, nifty_warnings = ${JSON.stringify(warnings)}::jsonb, updated_at = now()
      WHERE id = ${draftId}::uuid`);
    return { ok: true };
  }
  const [d] = await rows(sql`SELECT ai_meta FROM listing_drafts WHERE id = ${draftId}::uuid AND status = 'approved'`);
  const re = d ? reopenOf(d.ai_meta) : null;
  if (!d || !re) return { ok: false, error: "Draft isn't an approved reopened listing any more" };
  const venues: Record<string, string> = {};
  for (const [k, v] of Object.entries(r.venues ?? {})) venues[String(k).slice(0, 20)] = String(v).slice(0, 60);
  const entry = { ...re, sentAt: new Date().toISOString(), venues };
  const done = await rows(sql`
    UPDATE listing_drafts SET status = 'published', nifty_error = NULL, nifty_warnings = ${JSON.stringify(warnings)}::jsonb, updated_at = now(),
      ai_meta = (COALESCE(ai_meta, '{}'::jsonb) - 'reopen')
        || jsonb_build_object('reopened', COALESCE(ai_meta->'reopened', '[]'::jsonb) || ${JSON.stringify([entry])}::jsonb)
    WHERE id = ${draftId}::uuid AND status = 'approved' RETURNING registry_item_id, title`);
  if (!done.length) return { ok: false, error: "Draft changed while recording" };
  // The registry's title follows the listing (the eBay mirror catches up on its own sweep).
  const reg = done[0].registry_item_id;
  const title = done[0].title as string | null;
  if (reg && title) {
    await db.execute(sql`
      UPDATE registry_items SET title = ${title}, title_normalized = lower(regexp_replace(trim(${title}), '\\s+', ' ', 'g')), updated_at = now()
      WHERE id = ${String(reg)}`).catch(() => undefined);
  }
  return { ok: true };
}
