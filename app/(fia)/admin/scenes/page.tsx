// /admin/scenes: "in a scene" photos on Todd's own sites. The off switch,
// one switch per scene, and every photo made so far. See docs/SCENES.md.
import Link from "next/link";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { olderReady, scenesReady } from "@/lib/scenes/build";
import { FAMILIES, OLDER } from "@/lib/scenes/choose";
import { getSceneSettings } from "@/lib/scenes/settings";
import { sceneWording } from "@/lib/scenes/wording";
import SceneControls, { type SceneTile } from "./SceneControls";

export const dynamic = "force-dynamic";

type Row = Record<string, unknown>;
const rows = async (q: ReturnType<typeof sql>) => ((await db.execute(q)) as { rows?: Row[] }).rows ?? [];

const PER_PAGE = 60;
const VIEWS = [{ key: "all", name: "All" }, { key: "scans", name: "From your scans" }, { key: "older", name: "Older postcards" }, { key: "hidden", name: "Hidden" }] as const;

export default async function ScenesAdminPage({ searchParams }: { searchParams: { view?: string; page?: string } }) {
  const [ready, older, settings] = await Promise.all([scenesReady(), olderReady(), getSceneSettings()]);
  const view = VIEWS.find((v) => v.key === searchParams.view)?.key ?? "all";
  const page = Math.max(1, Math.floor(Number(searchParams.page)) || 1);

  // Both kinds of photo as one list.
  const both = sql`
    SELECT 'scans' AS kind, s.draft_id::text AS id, s.status, s.reason, s.url, s.family, s.sizes, s.pieces, NULL::text AS size_from, s.hidden, s.updated_at,
      e.title, e.item_id
    FROM scene_photos s JOIN listing_drafts l ON l.id = s.draft_id
    LEFT JOIN registry_items r ON r.id = l.registry_item_id
    JOIN ebay_listings e ON e.item_id = COALESCE(r.primary_ebay_item_id, l.ai_meta->>'ebayItemId') AND e.quantity > 0
    ${older ? sql`UNION ALL
    SELECT 'older', o.item_id, o.status, o.reason, o.url, o.family, o.sizes, 1, o.size_from, o.hidden, o.updated_at, e.title, e.item_id
    FROM scene_photos_older o JOIN ebay_listings e ON e.item_id = o.item_id AND e.quantity > 0` : sql``}`;
  const only = view === "hidden" ? sql`AND hidden` : view === "all" ? sql`` : sql`AND kind = ${view}`;
  const [counts, held, total, photos] = ready
    ? await Promise.all([
        rows(sql`SELECT status, count(*)::int AS n FROM (${both}) p GROUP BY 1`),
        rows(sql`SELECT regexp_replace(reason, '[0-9.]+', '#', 'g') AS why, count(*)::int AS n FROM (${both}) p WHERE status IN ('held', 'error') GROUP BY 1 ORDER BY 2 DESC LIMIT 10`),
        rows(sql`SELECT count(*)::int AS n FROM (${both}) p WHERE status = 'ready' ${only}`),
        rows(sql`SELECT * FROM (${both}) p WHERE status = 'ready' ${only} ORDER BY updated_at DESC, id LIMIT ${PER_PAGE} OFFSET ${(page - 1) * PER_PAGE}`),
      ])
    : [[], [], [], []];
  const n = (k: string) => Number(counts.find((c) => c.status === k)?.n ?? 0);
  const count = Number(total[0]?.n ?? 0), pages = Math.max(1, Math.ceil(count / PER_PAGE));
  const link = (v: string, p = 1) => `/admin/scenes?view=${v}${p > 1 ? `&page=${p}` : ""}#photos`;
  const tiles: SceneTile[] = photos.map((p) => ({
    id: String(p.id), url: String(p.url), hidden: p.hidden === true, itemId: String(p.item_id),
    title: String(p.title ?? "").replace(/&amp;/g, "&").replace(/&apos;/g, "'").replace(/&quot;/g, '"'),
    note: sceneWording({ family: String(p.family), sizes: p.sizes as Array<[number, number]>, pieces: Number(p.pieces), sizeFrom: p.size_from ? String(p.size_from) : undefined }).note,
  }));

  return (
    <section className="container-content py-12 space-y-8">
      <div>
        <h1 className="font-marker text-3xl md:text-4xl mb-3">Scene photos</h1>
        <p className="text-brand-ink/70 max-w-prose">
          Your real scan on an easel, on a wall or in a frame, at true size (older postcards without a scale say &ldquo;standard postcard size&rdquo;). It shows last, after all your real photos, on foundinalabama.com,
          theephemeralstate.com and revelryandreverence.com only. Nothing here goes to Nifty, eBay or any other marketplace.
        </p>
      </div>
      {!ready && <p className="rounded-md border border-red-300 bg-red-50 p-4 text-sm">Run npm run db:migrate first (migration 0078).</p>}
      {ready && !older && <p className="rounded-md border border-amber-300 bg-amber-50 p-4 text-sm">Older postcards need one more step: run npm run db:migrate (migration 0079). Everything else is working.</p>}
      <SceneControls initial={settings} families={[...FAMILIES, OLDER].map((f) => ({ ...f }))} tiles={tiles} ready={ready}>
        <nav id="photos" className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm" aria-label="Which photos">
          {VIEWS.map((v) => <Link key={v.key} href={link(v.key)} aria-current={v.key === view ? "page" : undefined} className={v.key === view ? "font-semibold" : "underline underline-offset-2"}>{v.name}</Link>)}
          <span className="text-brand-ink/60">{count.toLocaleString("en-US")} photos{pages > 1 ? `, page ${page} of ${pages}` : ""}</span>
          {page > 1 && <Link className="underline underline-offset-2" href={link(view, page - 1)}>Previous page</Link>}
          {page < pages && <Link className="underline underline-offset-2" href={link(view, page + 1)}>Next page</Link>}
        </nav>
      </SceneControls>
      <div className="text-sm text-brand-ink/70 max-w-prose space-y-1">
        <p>{n("ready")} made, {n("held")} held because the size or edges weren&rsquo;t certain, {n("none")} with no scene that suits them{n("error") ? `, ${n("error")} that failed and will be tried again` : ""}.</p>
        {held.map((h) => <p key={String(h.why)} className="text-xs text-brand-ink/50">{String(h.n)} × {String(h.why)}</p>)}
      </div>
    </section>
  );
}
