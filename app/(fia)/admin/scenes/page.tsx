// /admin/scenes: "in a scene" photos on Todd's own sites. The off switch,
// one switch per scene, and every photo made so far. See docs/SCENES.md.
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { scenesReady } from "@/lib/scenes/build";
import { FAMILIES } from "@/lib/scenes/choose";
import { getSceneSettings } from "@/lib/scenes/settings";
import { sceneWording } from "@/lib/scenes/wording";
import SceneControls, { type SceneTile } from "./SceneControls";

export const dynamic = "force-dynamic";

type Row = Record<string, unknown>;
const rows = async (q: ReturnType<typeof sql>) => ((await db.execute(q)) as { rows?: Row[] }).rows ?? [];

export default async function ScenesAdminPage() {
  const ready = await scenesReady();
  const settings = await getSceneSettings();
  const counts = ready ? await rows(sql`SELECT status, count(*)::int AS n FROM scene_photos GROUP BY 1`) : [];
  const held = ready
    ? await rows(sql`SELECT regexp_replace(reason, '[0-9.]+', '#', 'g') AS why, count(*)::int AS n FROM scene_photos WHERE status IN ('held', 'error') GROUP BY 1 ORDER BY 2 DESC LIMIT 8`)
    : [];
  const photos = ready
    ? await rows(sql`
        SELECT s.draft_id, s.url, s.family, s.sizes, s.pieces, s.hidden, COALESCE(e.title, l.title) AS title, e.item_id
        FROM scene_photos s JOIN listing_drafts l ON l.id = s.draft_id
        LEFT JOIN registry_items r ON r.id = l.registry_item_id
        JOIN ebay_listings e ON e.item_id = COALESCE(r.primary_ebay_item_id, l.ai_meta->>'ebayItemId') AND e.quantity > 0
        WHERE s.status = 'ready' ORDER BY s.updated_at DESC LIMIT 120`)
    : [];
  const n = (k: string) => Number(counts.find((c) => c.status === k)?.n ?? 0);
  const tiles: SceneTile[] = photos.map((p) => ({
    draftId: String(p.draft_id), url: String(p.url), hidden: p.hidden === true, itemId: String(p.item_id),
    title: String(p.title ?? "").replace(/&amp;/g, "&").replace(/&apos;/g, "'").replace(/&quot;/g, '"'),
    note: sceneWording({ family: String(p.family), sizes: p.sizes as Array<[number, number]>, pieces: Number(p.pieces) }).note,
  }));

  return (
    <section className="container-content py-12 space-y-8">
      <div>
        <h1 className="font-marker text-3xl md:text-4xl mb-3">Scene photos</h1>
        <p className="text-brand-ink/70 max-w-prose">
          Your real scan on an easel, on a wall or in a frame, at true size. It shows last, after all your real photos, on foundinalabama.com,
          theephemeralstate.com and revelryandreverence.com only. Nothing here goes to Nifty, eBay or any other marketplace.
        </p>
      </div>
      {!ready && <p className="rounded-md border border-red-300 bg-red-50 p-4 text-sm">Run npm run db:migrate first (migration 0078).</p>}
      <SceneControls initial={settings} families={FAMILIES.map((f) => ({ ...f }))} tiles={tiles} ready={ready} />
      <div className="text-sm text-brand-ink/70 max-w-prose space-y-1">
        <p>{n("ready")} made, {n("held")} held because the true size wasn&rsquo;t certain, {n("none")} with no scene that suits them{n("error") ? `, ${n("error")} that failed and will be tried again` : ""}.</p>
        {held.map((h) => <p key={String(h.why)} className="text-xs text-brand-ink/50">{String(h.n)} × {String(h.why)}</p>)}
      </div>
    </section>
  );
}
