// The scene photo for one product page, or null. Never breaks a page: any
// problem (switched off, migration not run, no photo) is simply "no photo".
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { OLDER } from "./choose";
import { getSceneSettings } from "./settings";
import { sceneWording, type SceneView } from "./wording";

export async function getSceneView(ebayItemId: string): Promise<SceneView | null> {
  try {
    const set = await getSceneSettings();
    if (!set.show) return null;
    // Through the item registry, so a relisted item (new eBay number) keeps
    // its photo; the draft's own eBay number is the fallback.
    const res = (await db.execute(sql`
      SELECT s.url, s.family, s.sizes, s.pieces
      FROM scene_photos s
      JOIN listing_drafts l ON l.id = s.draft_id
      LEFT JOIN registry_items r ON r.id = l.registry_item_id
      WHERE s.status = 'ready' AND NOT s.hidden AND s.url IS NOT NULL
        AND (r.primary_ebay_item_id = ${ebayItemId} OR (r.primary_ebay_item_id IS NULL AND l.ai_meta->>'ebayItemId' = ${ebayItemId}))
      ORDER BY s.updated_at DESC LIMIT 1`)) as { rows?: Array<Record<string, unknown>> };
    const row = res.rows?.[0];
    if (!row && !set.off.includes(OLDER.key)) return await olderView(ebayItemId, set.off);
    if (!row || set.off.includes(String(row.family))) return null;
    const p = { family: String(row.family), sizes: row.sizes as Array<[number, number]>, pieces: Number(row.pieces) };
    return { url: String(row.url), ...sceneWording(p) };
  } catch (err) {
    console.warn(`[scenes] no scene photo for ${ebayItemId}:`, err instanceof Error ? err.message : err);
    return null;
  }
}

/** An older postcard's photo, by its eBay number (migration 0079). */
async function olderView(ebayItemId: string, off: string[]): Promise<SceneView | null> {
  const res = (await db.execute(sql`
    SELECT url, family, sizes, size_from FROM scene_photos_older
    WHERE item_id = ${ebayItemId} AND status = 'ready' AND NOT hidden AND url IS NOT NULL`)) as { rows?: Array<Record<string, unknown>> };
  const row = res.rows?.[0];
  if (!row || off.includes(String(row.family))) return null;
  return { url: String(row.url), ...sceneWording({ family: String(row.family), sizes: row.sizes as Array<[number, number]>, pieces: 1, sizeFrom: String(row.size_from) }) };
}
