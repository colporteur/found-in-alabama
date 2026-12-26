// Sold pieces shown at the bottom of each category (docs/SOLD.md).
//
// sold_items keeps what the page needs after the listing is gone: title,
// shelves and a photo. Whether it is still sold, and when, is read from the
// item registry each time, so a canceled sale drops out by itself.
import { sql } from "drizzle-orm";
import sharp from "sharp";
import { db } from "@/db";
import { decodeEntities } from "@/lib/ebay/storefront";
import { putObject, publicUrl, r2Config } from "@/lib/storage/r2";
import { largeEbayImage } from "@/lib/tes/images";
import { soldLabel } from "./sold-core";

type Row = Record<string, unknown>;
const rows = async (q: ReturnType<typeof sql>): Promise<Row[]> => ((await db.execute(q)) as unknown as { rows?: Row[] }).rows ?? [];

/** Most shown on one page. */
export const SOLD_LIMIT = 240;

export type SoldPiece = { id: string; title: string; imageUrl: string; label: string };
export type SoldList = { items: SoldPiece[]; total: number };

/** Newest sales first. Never breaks the page: no table, no sold section. */
export async function getSoldItems(categoryIds: string[]): Promise<SoldList> {
  if (!categoryIds.length) return { items: [], total: 0 };
  const ids = sql.join(categoryIds.map((c) => sql`${c}`), sql`, `);
  try {
    const res = await rows(sql`
      SELECT s.registry_item_id AS id, s.title, COALESCE(s.photo_url, s.image_url) AS img, r.sold_at::text AS at, count(*) OVER ()::int AS total
      FROM sold_items s JOIN registry_items r ON r.id = s.registry_item_id
      WHERE (s.category_1_id IN (${ids}) OR s.category_2_id IN (${ids}))
        AND r.status IN ('sold', 'shipped') AND r.sold_at IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM ebay_listings e WHERE e.item_id = r.primary_ebay_item_id AND e.quantity > 0)
      ORDER BY r.sold_at DESC, s.registry_item_id LIMIT ${SOLD_LIMIT}`);
    return {
      total: Number(res[0]?.total ?? 0),
      items: res.map((r) => ({ id: String(r.id), title: decodeEntities(String(r.title)), imageUrl: String(r.img), label: soldLabel(String(r.at)) })),
    };
  } catch (err) {
    console.warn("[sold] couldn't read sold items:", err instanceof Error ? err.message : err);
    return { items: [], total: 0 };
  }
}

/** Add newly sold pieces. Same rules as the first fill in migration 0080. */
async function recordSold(): Promise<number> {
  const res = await rows(sql`
    INSERT INTO sold_items (registry_item_id, title, category_1_id, category_2_id, image_url)
    SELECT id, title, cat1, NULLIF(cat2, cat1), img FROM (
      SELECT r.id, r.title,
        COALESCE(e.store_category_1_id, d.cats->>0, i.ebay_store_category_id) AS cat1,
        CASE WHEN e.item_id IS NOT NULL THEN e.store_category_2_id ELSE d.cats->>1 END AS cat2,
        COALESCE(e.primary_image_url, i.hero_image) AS img
      FROM registry_items r
      LEFT JOIN ebay_listings e ON e.item_id = r.primary_ebay_item_id
      LEFT JOIN items i ON i.id = r.nifty_item_ref
      LEFT JOIN LATERAL (SELECT x.store_category_ids AS cats FROM listing_drafts x WHERE x.registry_item_id = r.id ORDER BY x.updated_at DESC LIMIT 1) d ON true
      WHERE r.status IN ('sold', 'shipped') AND r.sold_at IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM sold_items s WHERE s.registry_item_id = r.id)
    ) s WHERE cat1 IS NOT NULL AND img IS NOT NULL
    ON CONFLICT DO NOTHING RETURNING registry_item_id`);
  return res.length;
}

/** Keep our own small copy of each photo, since marketplaces drop theirs in time. */
async function keepPhotos(until: number): Promise<{ kept: number; failed: number }> {
  const out = { kept: 0, failed: 0 };
  const cfg = r2Config();
  if (!cfg) return out;
  const todo = await rows(sql`
    SELECT s.registry_item_id AS id, s.image_url AS img FROM sold_items s JOIN registry_items r ON r.id = s.registry_item_id
    WHERE s.photo_url IS NULL AND s.photo_tries < 5 ORDER BY s.photo_tries, r.sold_at LIMIT 500`);
  const one = async (t: Row) => {
    const id = String(t.id);
    try {
      const url = largeEbayImage(String(t.img));
      if (!/^https:\/\//.test(url)) throw new Error("not an https photo");
      const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const jpeg = await sharp(Buffer.from(await res.arrayBuffer())).rotate().flatten({ background: "#fff" })
        .resize(700, 700, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 80 }).toBuffer();
      const key = `sold/${id}.jpg`;
      await putObject(cfg, key, jpeg, "image/jpeg");
      await db.execute(sql`UPDATE sold_items SET photo_url = ${publicUrl(cfg, key)} WHERE registry_item_id = ${id}`);
      out.kept++;
    } catch (err) {
      out.failed++;
      console.warn(`[sold] photo ${id}:`, err instanceof Error ? err.message : err);
      await db.execute(sql`UPDATE sold_items SET photo_tries = photo_tries + 1 WHERE registry_item_id = ${id}`);
    }
  };
  for (let i = 0; i < todo.length && Date.now() < until; i += 4) await Promise.all(todo.slice(i, i + 4).map(one));
  return out;
}

export async function syncSold(budgetMs: number) {
  const until = Date.now() + budgetMs;
  const [t] = await rows(sql`SELECT to_regclass('public.sold_items') IS NOT NULL AS ok`);
  if (t?.ok !== true) return { ready: false as const };
  const added = await recordSold();
  return { ready: true as const, added, ...(await keepPhotos(until)) };
}
