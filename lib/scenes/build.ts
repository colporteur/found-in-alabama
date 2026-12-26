// Makes scene photos for live listings, ahead of time (hourly, or from
// /admin/scenes). Reads the draft's stored scans; never changes them, the
// draft, or anything on a marketplace. Writes only scene_photos rows and new
// files under scenes/ in photo storage.
import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { putObject, publicUrl, r2Config, type R2Config } from "@/lib/storage/r2";
import { largeEbayImage } from "@/lib/tes/images";
import { chooseFamilies, MATTED, OLDER, pickFrom, SIX, titlePieces, type Family } from "./choose";
import { composeScene, type Piece } from "./compose";
import { loadPlate, loadScenes } from "./library";
import { measureOlder } from "./older";
import { refreshItemPages } from "./purge";
import { getSceneSettings } from "./settings";
import { measurePiece } from "./size";

/** Raise this when the scenes or the code change, to remake every photo. */
export const SCENES_VERSION = 3;
/** The same for older postcards. Kept apart so new scenes for scans don't redo thousands of them. */
export const OLDER_VERSION = 2;

type Row = Record<string, unknown>;
async function rows(q: ReturnType<typeof sql>): Promise<Row[]> {
  return ((await db.execute(q)) as { rows?: Row[] }).rows ?? [];
}
const plain = (s: unknown) => String(s ?? "").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'");

export type Photo = { id: string; draftId: string; position: number; role: string | null; url: string };

/** The front: "front", else the first scan that isn't a cover, back, inside or detail. */
export function frontPhoto(photos: Photo[]): Photo | null {
  const own = [...photos].sort((a, b) => a.position - b.position).filter((p) => p.role !== "cover");
  return own.find((p) => p.role === "front") ?? own.find((p) => !["back", "inside", "detail"].includes(p.role ?? "")) ?? null;
}

/** Photo ids piece by piece for a lot, or null for a single item. */
export function lotPieces(aiMeta: unknown): string[][] | null {
  const m = (aiMeta ?? {}) as { lot?: { parts?: Array<{ photos?: Array<{ id: string }> }> }; folderLot?: { pieces?: Array<{ photoId?: string }> } };
  if (m.lot) return (m.lot.parts ?? []).map((p) => (p.photos ?? []).map((x) => String(x.id)));
  if (m.folderLot) return (m.folderLot.pieces ?? []).map((p) => (p.photoId ? [String(p.photoId)] : []));
  return null;
}

type Outcome = {
  status: "ready" | "none" | "held";
  family?: string; sceneId?: string; url?: string; width?: number; height?: number;
  sizes?: Array<[number, number]>; pieces?: number; reason?: string;
};

async function buildOne(d: Row, cfg: R2Config): Promise<Outcome> {
  const parts = lotPieces(d.ai_meta);
  const title = plain(d.title);
  const pieces = parts ? Math.max(1, parts.length) : titlePieces(title);
  // Only an FIA lot knows its cards one by one, which the wall needs.
  const pick = chooseFamilies({ title, siteCategory: plain(d.site_category_name), storeCategories: [plain(d.cat1), plain(d.cat2)].filter(Boolean), pieces });
  if ("reason" in pick) return { status: "none", reason: pick.reason, pieces };
  const first = pick.families[0], six = SIX.has(first), mat = MATTED[first];

  const ids = parts?.flat() ?? [];
  const photos = (await rows(parts && ids.length
    ? sql`SELECT id, draft_id, position, role, url FROM draft_photos WHERE uploaded_at IS NOT NULL AND id IN (${sql.join(ids.map((i) => sql`${i}::uuid`), sql`, `)})`
    : sql`SELECT id, draft_id, position, role, url FROM draft_photos WHERE uploaded_at IS NOT NULL AND draft_id = ${String(d.id)}::uuid AND position < 1000`
  )).map((p): Photo => ({ id: String(p.id), draftId: String(p.draft_id), position: Number(p.position), role: (p.role as string | null) ?? null, url: String(p.url) }));

  // A lot's own size is for its first piece only. Each piece keeps its own
  // in the draft it came from; without one, the scan has to tell.
  const partIds = (parts ? ((d.ai_meta as { lot?: { parts?: Array<{ draftId?: string }> } }).lot?.parts ?? []) : []).map((p) => (/^[0-9a-f-]{36}$/i.test(p.draftId ?? "") ? String(p.draftId) : null));
  const known = partIds.filter((x): x is string => !!x);
  const partSizes = new Map(known.length
    ? (await rows(sql`SELECT id, facts->>'size_inches' AS size FROM listing_drafts WHERE id IN (${sql.join(known.map((i) => sql`${i}::uuid`), sql`, `)})`)).map((r) => [String(r.id), r.size as string | null])
    : []);
  const groups = parts ? parts.map((g) => photos.filter((p) => g.includes(p.id))) : [photos];
  const recorded = parts ? null : (d.size as string | null);
  const need = six ? 6 : 1;
  const good: Piece[] = [], used: string[] = [];
  let why = "no front scan";
  for (const [i, g] of groups.entries()) {
    if (good.length === need) break;
    const f = frontPhoto(g);
    if (!f) continue;
    const res = await fetch(f.url, { signal: AbortSignal.timeout(20_000) });
    if (!res.ok) throw new Error(`Couldn't read a scan (HTTP ${res.status})`);
    const scan = Buffer.from(await res.arrayBuffer());
    const m = await measurePiece(scan, parts ? partSizes.get(partIds[i] ?? "") ?? null : recorded, { mat });
    if (!m.ok) { why = m.reason; continue; }
    // Six frames of one size: leave out a piece too big for them.
    if (six && Math.max(m.widthIn, m.heightIn) > 6.1) { why = "too big for the frames"; continue; }
    good.push({ ...m, scan }); used.push(f.id);
  }
  if (good.length < need) return { status: "held", family: first, pieces, reason: need > 1 ? `only ${good.length} of ${groups.length} pieces could be measured (${why})` : why };

  return finish(cfg, String(d.id), pick.families, good, pieces);
}

/** Pick the picture, put the piece(s) in it and store it. */
async function finish(cfg: R2Config, folder: string, families: Family[], good: Piece[], pieces: number): Promise<Outcome> {
  const pick = pickFrom(await loadScenes(), families, good);
  const sizes = good.map((p): [number, number] => [Math.round(p.widthIn * 100) / 100, Math.round(p.heightIn * 100) / 100]);
  if (!pick) return { status: "none", family: families[0], pieces, sizes, reason: `too big for the scenes (${sizes[0].join(" × ")} in)` };
  const { family, scene } = pick;
  const out = await composeScene(await loadPlate(scene), good);
  const hash = createHash("sha256").update(out.jpeg).digest("hex").slice(0, 12);
  const key = `scenes/${folder}/${scene.id}-${hash}.jpg`;
  await putObject(cfg, key, out.jpeg, "image/jpeg");
  return { status: "ready", family, sceneId: scene.id, url: publicUrl(cfg, key), width: out.width, height: out.height, sizes, pieces };
}

export async function scenesReady(): Promise<boolean> {
  const [r] = await rows(sql`SELECT to_regclass('public.scene_photos') IS NOT NULL AS ok`);
  return r?.ok === true;
}

export async function olderReady(): Promise<boolean> {
  const [r] = await rows(sql`SELECT to_regclass('public.scene_photos_older') IS NOT NULL AS ok`);
  return r?.ok === true;
}

/** An older postcard, from the listing's own first photo at full size. */
async function buildOlder(d: Row, cfg: R2Config): Promise<Outcome & { sizeFrom?: string }> {
  const title = plain(d.title);
  const pick = chooseFamilies({ title, siteCategory: plain(d.site_category_name), storeCategories: [], pieces: titlePieces(title) });
  if ("reason" in pick) return { status: "none", reason: pick.reason };
  const family = pick.families[0];
  if (SIX.has(family)) return { status: "none", reason: "a lot" };
  const url = largeEbayImage(String(d.photo));
  if (!/^https:\/\/i\.ebayimg\.com\//.test(url)) return { status: "held", family, reason: "the photo isn't on eBay's photo server" };
  const res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`Couldn't read the listing photo (HTTP ${res.status})`);
  const scan = Buffer.from(await res.arrayBuffer());
  const m = await measureOlder(scan, title, d.description as string | null);
  if (!m.ok) return { status: "held", family, reason: m.reason };
  return { ...(await finish(cfg, String(d.item_id), pick.families, [{ ...m, scan }], 1)), sizeFrom: m.basis };
}

/** Live listings with no photo decision yet, or whose draft changed since. */
const todo = sql`
  FROM listing_drafts l
  LEFT JOIN registry_items r ON r.id = l.registry_item_id
  JOIN ebay_listings e ON e.item_id = COALESCE(r.primary_ebay_item_id, l.ai_meta->>'ebayItemId')
  LEFT JOIN scene_photos s ON s.draft_id = l.id
  LEFT JOIN ebay_store_categories c1 ON c1.category_id = e.store_category_1_id
  LEFT JOIN ebay_store_categories c2 ON c2.category_id = e.store_category_2_id
  WHERE l.status = 'published' AND e.quantity > 0
    AND (s.draft_id IS NULL OR s.version <> ${SCENES_VERSION} OR l.updated_at > s.updated_at)
    AND (s.status IS DISTINCT FROM 'error' OR s.updated_at < now() - interval '1 day')`;

/** Live postcards FIA didn't write, not looked at yet or changed since. */
const source = sql`md5(concat_ws('|', e.image_urls->>0, e.title, e.description))`;
const todoOlder = sql`
  FROM ebay_listings e
  LEFT JOIN scene_photos_older s ON s.item_id = e.item_id
  WHERE e.quantity > 0 AND e.site_category_name ILIKE '%postcard%' AND e.image_urls->>0 IS NOT NULL
    AND e.item_id NOT IN (
      SELECT COALESCE(r.primary_ebay_item_id, l.ai_meta->>'ebayItemId') FROM listing_drafts l
      LEFT JOIN registry_items r ON r.id = l.registry_item_id
      WHERE l.status = 'published' AND COALESCE(r.primary_ebay_item_id, l.ai_meta->>'ebayItemId') IS NOT NULL)
    AND (s.item_id IS NULL OR s.version <> ${OLDER_VERSION} OR s.source <> ${source}
      -- made before the holiday mantel existed
      OR (s.scene_id LIKE 'easel%' AND e.title ~* '\\m(christmas|xmas|x-mas|santa|noel|yule|yuletide|nativity)\\M'))
    AND (s.status IS DISTINCT FROM 'error' OR s.updated_at < now() - interval '1 day')`;

/** Work through a list a few at a time until the time is up. */
async function each(list: Row[], until: number, fn: (d: Row) => Promise<void>, lanes = 3): Promise<void> {
  let next = 0;
  await Promise.all(Array.from({ length: lanes }, async () => {
    while (next < list.length && Date.now() < until) await fn(list[next++]);
  }));
}

export type BuildReport = { made: number; none: number; held: number; errors: number; left: number; stopped?: string };

export async function buildScenes(budgetMs: number): Promise<BuildReport> {
  const rep: BuildReport = { made: 0, none: 0, held: 0, errors: 0, left: 0 };
  const cfg = r2Config();
  if (!cfg) return { ...rep, stopped: "Photo storage (R2) is not configured" };
  const set = await getSceneSettings();
  if (!set.make) return { ...rep, stopped: "Making photos is switched off" };
  const end = Date.now() + budgetMs;
  // Older postcards get at least half of each run, so a long line of scans
  // can't hold them up. Whatever one side doesn't use goes to the other.
  const older = !set.off.includes(OLDER.key) && (await olderReady());
  const [w] = older ? await rows(sql`SELECT count(*)::int AS n ${todoOlder}`) : [];
  const half = Number(w?.n ?? 0) > 0 ? Date.now() + budgetMs / 2 : end;
  const batch = await rows(sql`
    SELECT l.id, l.ai_meta, l.facts->>'size_inches' AS size, e.title, e.site_category_name, c1.name AS cat1, c2.name AS cat2
    ${todo} ORDER BY e.start_time DESC NULLS LAST LIMIT 1000`);
  await each(batch, half, async (d) => {
    let o: Outcome | { status: "error"; reason: string };
    try {
      o = await buildOne(d, cfg);
    } catch (err) {
      o = { status: "error", reason: (err instanceof Error ? err.message : String(err)).slice(0, 300) };
      console.warn(`[scenes] ${String(d.id)}:`, err);
    }
    const x = o as Outcome;
    await db.execute(sql`
      INSERT INTO scene_photos (draft_id, status, family, scene_id, url, width, height, sizes, pieces, reason, version)
      VALUES (${String(d.id)}::uuid, ${o.status}, ${x.family ?? null}, ${x.sceneId ?? null}, ${x.url ?? null}, ${x.width ?? null}, ${x.height ?? null},
              ${JSON.stringify(x.sizes ?? [])}::jsonb, ${x.pieces ?? 1}, ${o.reason ?? null}, ${SCENES_VERSION})
      ON CONFLICT (draft_id) DO UPDATE SET status = EXCLUDED.status, family = EXCLUDED.family, scene_id = EXCLUDED.scene_id, url = EXCLUDED.url,
        width = EXCLUDED.width, height = EXCLUDED.height, sizes = EXCLUDED.sizes, pieces = EXCLUDED.pieces, reason = EXCLUDED.reason,
        version = EXCLUDED.version, updated_at = now()`);
    if (o.status === "ready") rep.made++;
    else if (o.status === "error") rep.errors++;
    else rep[o.status]++;
  });
  // Then older postcards, with whatever time is left.
  const cards = older && Date.now() < end
    ? await rows(sql`SELECT e.item_id, e.title, e.description, e.site_category_name, e.image_urls->>0 AS photo, ${source} AS source ${todoOlder} ORDER BY e.start_time DESC NULLS LAST LIMIT 1000`)
    : [];
  await each(cards, end, async (d) => {
    let x: Omit<Outcome, "status"> & { status: Outcome["status"] | "error"; sizeFrom?: string };
    try {
      x = await buildOlder(d, cfg);
    } catch (err) {
      x = { status: "error", reason: (err instanceof Error ? err.message : String(err)).slice(0, 300) };
      console.warn(`[scenes] ${String(d.item_id)}:`, err);
    }
    await db.execute(sql`
      INSERT INTO scene_photos_older (item_id, status, family, scene_id, url, width, height, sizes, size_from, reason, source, version)
      VALUES (${String(d.item_id)}, ${x.status}, ${x.family ?? null}, ${x.sceneId ?? null}, ${x.url ?? null}, ${x.width ?? null}, ${x.height ?? null},
              ${JSON.stringify(x.sizes ?? [])}::jsonb, ${x.sizeFrom ?? null}, ${x.reason ?? null}, ${String(d.source)}, ${OLDER_VERSION})
      ON CONFLICT (item_id) DO UPDATE SET status = EXCLUDED.status, family = EXCLUDED.family, scene_id = EXCLUDED.scene_id, url = EXCLUDED.url,
        width = EXCLUDED.width, height = EXCLUDED.height, sizes = EXCLUDED.sizes, size_from = EXCLUDED.size_from, reason = EXCLUDED.reason,
        source = EXCLUDED.source, version = EXCLUDED.version, updated_at = now()`);
    if (x.status === "ready") rep.made++;
    else if (x.status === "error") rep.errors++;
    else rep[x.status]++;
  });
  if (rep.made) refreshItemPages();
  const [c] = await rows(sql`SELECT count(*)::int AS n ${todo}`);
  const [c2] = older ? await rows(sql`SELECT count(*)::int AS n ${todoOlder}`) : [];
  rep.left = Number(c?.n ?? 0) + Number(c2?.n ?? 0);
  return rep;
}
