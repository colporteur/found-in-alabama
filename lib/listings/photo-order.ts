// Put a draft's photos in a new order, take one off, or put one back (the
// draft page's photo strip). Only the listed photos move; originals waiting
// at position 1001+ ("kept, not listed": lots) stay where they are.
//
// A photo taken off leaves draft_photos, so the writer, Claude, Nifty and
// eBay no longer get it. Its row is kept in ai_meta.removedPhotos and its
// file stays in storage, which is what "Put back" uses.

import { db } from "@/db";
import { sql } from "drizzle-orm";
import { folderLotOf } from "./folder-lot";
import type { LotMeta } from "./lots";
import { ROTATABLE } from "./photos";
import { MAX_PHOTOS } from "./validate";

type Row = Record<string, unknown>;
async function rows(q: ReturnType<typeof sql>): Promise<Row[]> {
  const res = (await db.execute(q)) as { rows?: Row[] };
  return res.rows ?? [];
}

const PARK_FROM = 1001;
/** How many taken-off photos a draft remembers. */
const KEEP_REMOVED = 40;
const STALE = "The photos changed since the page was opened. Reload the page and try again.";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const statuses = () => sql.join(ROTATABLE.map((s) => sql`${s}`), sql`, `);

async function load(draftId: string) {
  if (!UUID.test(draftId)) throw new Error("Bad id");
  const [d] = await rows(sql`SELECT status, ai_meta FROM listing_drafts WHERE id = ${draftId}::uuid`);
  if (!d) throw new Error("No such draft");
  if (!ROTATABLE.includes(String(d.status)))
    throw new Error(`Photos can't be changed once a draft is "${String(d.status).replace("_", " ")}"`);
  const photos = await rows(sql`
    SELECT id, position, role, url, storage_key, uploaded_at FROM draft_photos WHERE draft_id = ${draftId}::uuid ORDER BY position`);
  return { meta: (d.ai_meta ?? {}) as Record<string, unknown>, photos };
}

const listedIds = (photos: Row[]) => photos.filter((p) => Number(p.position) < PARK_FROM).map((p) => String(p.id));

/** Number the listed photos 1, 2, 3… in this order. Two whole-set steps, so
 *  the (draft, position) unique index never sees two photos in one place. */
async function number(draftId: string, ids: string[]): Promise<void> {
  const list = sql`unnest(${`{${ids.join(",")}}`}::uuid[]) WITH ORDINALITY AS v(id, n)`;
  await db.execute(sql`
    UPDATE draft_photos p SET position = -400000 - v.n::int FROM ${list} WHERE p.id = v.id AND p.draft_id = ${draftId}::uuid`);
  await db.execute(sql`
    UPDATE draft_photos p SET position = v.n::int FROM ${list} WHERE p.id = v.id AND p.draft_id = ${draftId}::uuid`);
  await db.execute(sql`UPDATE listing_drafts SET updated_at = now() WHERE id = ${draftId}::uuid`);
}

/** `ids` is every listed photo, in the order wanted. */
export async function reorderPhotos(draftId: string, ids: string[]): Promise<void> {
  const { photos } = await load(draftId);
  const now = listedIds(photos);
  if (ids.length !== now.length || new Set(ids).size !== ids.length || !ids.every((id) => now.includes(id))) throw new Error(STALE);
  await number(draftId, ids);
}

export async function removePhoto(draftId: string, photoId: string): Promise<void> {
  const { meta, photos } = await load(draftId);
  const p = photos.find((x) => String(x.id) === photoId);
  if (!p) throw new Error(STALE);
  const listed = listedIds(photos);
  if (listed.length === 1 && listed[0] === photoId) throw new Error("A listing needs at least one photo.");
  if (folderLotOf(meta)?.pieces.some((x) => x.photoId === photoId))
    throw new Error("In a whole-folder lot each photo is one of the numbered pieces, so it can't be taken off here.");
  const lot = meta.lot as LotMeta | undefined;
  const have = new Set(photos.map((x) => String(x.id)));
  const piece = lot?.parts?.findIndex((part) => part.photos.some((x) => x.id === photoId)) ?? -1;
  if (piece >= 0 && lot!.parts[piece].photos.filter((x) => have.has(x.id)).length < 2)
    throw new Error(`That's the only photo of piece ${piece + 1} in this lot, so it can't be taken off.`);

  // One statement: the photo leaves and is remembered, or neither happens.
  const done = await rows(sql`
    WITH ok AS (SELECT id FROM listing_drafts WHERE id = ${draftId}::uuid AND status IN (${statuses()}) FOR UPDATE),
    gone AS (DELETE FROM draft_photos p USING ok WHERE p.draft_id = ok.id AND p.id = ${photoId}::uuid RETURNING p.*)
    UPDATE listing_drafts d SET updated_at = now(),
      ai_meta = COALESCE(d.ai_meta, '{}'::jsonb) || jsonb_build_object('removedPhotos',
        jsonb_build_array(to_jsonb(gone)) || COALESCE(d.ai_meta->'removedPhotos', '[]'::jsonb))
    FROM gone WHERE d.id = gone.draft_id RETURNING d.id`);
  if (!done.length) throw new Error(STALE);
  await db.execute(sql`
    UPDATE listing_drafts SET ai_meta = jsonb_set(ai_meta, '{removedPhotos}', jsonb_path_query_array(ai_meta->'removedPhotos', ${`$[0 to ${KEEP_REMOVED - 1}]`}::jsonpath))
    WHERE id = ${draftId}::uuid AND jsonb_array_length(ai_meta->'removedPhotos') > ${KEEP_REMOVED}`);
  // The lot's cover is gone: the next one made takes its place.
  if (lot?.coverPhotoId === photoId)
    await db.execute(sql`UPDATE listing_drafts SET ai_meta = jsonb_set(ai_meta, '{lot,coverPhotoId}', 'null'::jsonb) WHERE id = ${draftId}::uuid`);
  const left = listed.filter((id) => id !== photoId);
  if (left.length) await number(draftId, left);
}

/** Put a taken-off photo back where it was (or at the end). */
export async function restorePhoto(draftId: string, photoId: string): Promise<void> {
  const { meta, photos } = await load(draftId);
  const gone = removedPhotosOf(meta).find((x) => x.id === photoId);
  if (!gone) throw new Error(STALE);
  const listed = listedIds(photos);
  const parked = gone.position >= PARK_FROM;
  if (!parked && listed.length >= MAX_PHOTOS) throw new Error(`This listing already has ${MAX_PHOTOS} photos (eBay's limit). Take one off first.`);
  const end = Math.max(PARK_FROM - 1, ...photos.map((p) => Number(p.position))) + 1;
  await db.execute(sql`
    WITH was AS (
      SELECT e FROM listing_drafts d, jsonb_array_elements(d.ai_meta->'removedPhotos') e
      WHERE d.id = ${draftId}::uuid AND e->>'id' = ${photoId} LIMIT 1),
    back AS (
      INSERT INTO draft_photos
      SELECT r.* FROM was, jsonb_populate_record(NULL::draft_photos, was.e || jsonb_build_object('draft_id', ${draftId}::text, 'position', ${end}::int)) r
      ON CONFLICT DO NOTHING RETURNING id)
    UPDATE listing_drafts d SET updated_at = now(),
      ai_meta = jsonb_set(d.ai_meta, '{removedPhotos}',
        COALESCE((SELECT jsonb_agg(e) FROM jsonb_array_elements(d.ai_meta->'removedPhotos') e WHERE e->>'id' <> ${photoId}), '[]'::jsonb))
    WHERE d.id = ${draftId}::uuid`);
  const lot = meta.lot as LotMeta | undefined;
  if (lot && !lot.coverPhotoId && gone.role === "cover" && /\/cover\//.test(gone.url))
    await db.execute(sql`UPDATE listing_drafts SET ai_meta = jsonb_set(ai_meta, '{lot,coverPhotoId}', to_jsonb(${photoId}::text)) WHERE id = ${draftId}::uuid`);
  if (parked) return;
  const order = listed.filter((id) => id !== photoId);
  order.splice(Math.max(0, gone.position - 1), 0, photoId);
  await number(draftId, order);
}

export type RemovedPhoto = { id: string; url: string; role: string | null; position: number };

/** What "Put back" can offer. */
export function removedPhotosOf(aiMeta: unknown): RemovedPhoto[] {
  const list = ((aiMeta ?? {}) as Record<string, unknown>).removedPhotos;
  return (Array.isArray(list) ? (list as Row[]) : []).map((r) => ({
    id: String(r.id),
    url: String(r.url),
    role: r.role == null ? null : String(r.role),
    position: Number(r.position) || 1,
  }));
}
