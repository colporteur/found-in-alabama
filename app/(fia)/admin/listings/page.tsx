// /admin/listings — listing drafts. Items sent from the PC ("Send to
// listing" on the Scans page) or started in the manual lister (LIST-1),
// written by the listing writer and reviewed / approved here (LIST-2).
// Nothing here publishes.

import Link from "next/link";
import { draftsReady, listDrafts } from "@/lib/listings/drafts";
import { DraftGrid } from "./DraftGrid";
import { DraftTable } from "./DraftTable";
import { buildCategoryOptions } from "@/lib/ebay/auto-categorize";
import { loadParentShelves } from "@/lib/listings/bulk";
import { poolSummary } from "@/lib/listings/pool";
import { fixCounts } from "@/lib/listings/fixes";
import { openLots, OPEN_NUDGE_DAYS } from "@/lib/listings/open-lots";
import { journalPosts } from "@/lib/books/books";
import { ebayRoad } from "@/lib/ebay/publish";
import { EbayRoadBox } from "./EbayRoadBox";
import { loadSiteSets } from "@/lib/labels/items";
import { placeItem } from "@/lib/sites";
import type { Stores } from "./select-filter";

export const dynamic = "force-dynamic";

const STATUS_LABEL: Record<string, string> = {
  uploading: "Uploading photos",
  ready: "Ready to write",
  generating: "Writing",
  review: "To review",
  approved: "Approved",
  in_nifty: "In Nifty (draft)",
  published: "Published",
  sent_back: "Sent back",
  with_claude: "With Claude",
  lot_open: "Open lot",
  pooled: "In lot pool",
  sorting: "In Lot Builder",
  discarded: "Discarded",
};

export default async function ListingsPage({ searchParams }: { searchParams: { status?: string; view?: string } }) {
  if (!(await draftsReady())) {
    return (
      <section className="container-content py-12 max-w-3xl">
        <h1 className="font-marker text-4xl mb-4">Listings</h1>
        <p className="text-brand-ink/80">
          The listing tables don&apos;t exist yet. Run the migration (<code>npm run db:migrate</code>).
        </p>
      </section>
    );
  }
  const status =
    searchParams.status && (STATUS_LABEL[searchParams.status] || searchParams.status === "fix_open" || searchParams.status === "fix_done")
      ? searchParams.status
      : null;
  const fixes = await fixCounts().catch(() => ({ open: 0, done: 0 }));
  const table = searchParams.view === "table";
  const limit = table ? 300 : 100;
  const { drafts, counts } = await listDrafts(status, limit);
  // Each draft's home store, for the store filter.
  const sets = await loadSiteSets();
  const stores: Stores = {};
  if (sets) for (const d of drafts) if (d.storeCategoryIds.length) stores[d.id] = placeItem({ cats: d.storeCategoryIds }, sets).home;
  const shelves = (await buildCategoryOptions().catch(() => []))
    .map((o) => ({ id: o.id, path: o.path.replace(/&amp;/g, "&") }))
    .sort((a, b) => a.path.localeCompare(b.path));
  // Shelves with subcategories: pick one and FIA's AI picks the subcategory.
  const parents = (await loadParentShelves().catch(() => [])).map((p) => ({ id: p.id, path: p.path }));
  const hauls = journalPosts()
    .filter((p) => p.type === "haul")
    .map((p) => ({ slug: p.slug, title: p.title, date: p.date }));
  const open = await openLots().catch(() => []);
  const road = await ebayRoad().catch(() => ({ approved: [], fromNifty: [] }));
  const pool = await poolSummary().catch(() => ({ readyLots: 0, readyNames: [] as string[], candidates: 0 }));
  const href = (v: string | null, st: string | null = status) => {
    const p = new URLSearchParams();
    if (st) p.set("status", st);
    if (v) p.set("view", v);
    const q = p.toString();
    return `/admin/listings${q ? `?${q}` : ""}`;
  };
  const active = Object.entries(counts).filter(([k]) => k !== "discarded").reduce((a, [, v]) => a + v, 0);

  return (
    <section className={table ? "w-full px-4 md:px-6 py-12" : "container-content py-12"}>
      <p className="text-xs uppercase tracking-wider text-brand-earth mb-3">Inventory</p>
      <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
        <div>
          <h1 className="font-marker text-4xl md:text-5xl">Listings</h1>
          <p className="text-sm text-brand-ink/60 mt-2">
            Items on their way to becoming listings. Send items from the Scans page on your PC, or start one here.
          </p>
        </div>
        <div className="flex gap-2">
          <Link href="/admin/listings/pool" className="text-sm px-4 py-2 rounded border border-purple-700 text-purple-900 hover:bg-purple-50">
            Lot pool{counts.pooled ? ` (${counts.pooled})` : ""}
            {pool.readyLots > 0 && (
              <span className="ml-1.5 rounded bg-green-700 text-white text-xs font-bold px-1.5 py-0.5">{pool.readyLots} ready</span>
            )}
          </Link>
          <Link href="/admin/listings/lot-builder" className="text-sm px-4 py-2 rounded border border-purple-700 text-purple-900 hover:bg-purple-50">
            Lot Builder{counts.sorting ? ` (${counts.sorting})` : ""}
          </Link>
          <Link href="/admin/listings/settings" className="text-sm px-4 py-2 rounded border border-brand-ink/20 hover:border-brand-ink/50">
            Writer settings
          </Link>
          <Link
            href="/admin/listings/new"
            className="text-sm px-4 py-2 rounded font-medium bg-brand-ink text-white hover:bg-brand-ink/80"
          >
            New listing
          </Link>
        </div>
      </div>

      {(pool.readyLots > 0 || status === "pooled") && (
        <Link
          href="/admin/listings/pool"
          className="block mb-6 rounded-lg border-2 border-green-700 bg-green-50 p-3 text-sm hover:bg-green-100"
        >
          {pool.readyLots > 0 ? (
            <>
              <b>
                {pool.readyLots} lot{pool.readyLots === 1 ? "" : "s"} ready to list in the lot pool
              </b>
              : {pool.readyNames.slice(0, 4).join(" · ")}
              {pool.readyNames.length > 4 && ` · +${pool.readyNames.length - 4} more`}.{" "}
            </>
          ) : (
            <b>No lot in the pool is ready yet. </b>
          )}
          {status === "pooled" && "This list shows the single pieces sitting in LOTPOOL; the lots they're grouped into are on the Lot pool page. "}
          <span className="underline font-semibold">Open the Lot pool →</span>
        </Link>
      )}

      {(road.approved.length > 0 || road.fromNifty.length > 0) && <EbayRoadBox approved={road.approved} fromNifty={road.fromNifty} />}

      {open.length > 0 && (
        <div className="mb-6 rounded-lg border-2 border-teal-700 bg-teal-50 p-3 text-sm text-teal-900">
          <b>
            {open.length} open lot{open.length === 1 ? "" : "s"} waiting for more pieces
          </b>{" "}
          — Claude checks your next sends against {open.length === 1 ? "it" : "them"}:{" "}
          {open.map((o, i) => (
            <span key={o.id}>
              {i ? " · " : ""}
              <Link href={`/admin/listings/${o.id}`} className="underline">
                {o.title.slice(0, 60)}
              </Link>
              {o.days >= OPEN_NUDGE_DAYS && <span className="font-semibold text-amber-800"> (open {o.days} days — close it?)</span>}
            </span>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 mb-6 text-sm">
        <FilterChip href={href(table ? "table" : null, null)} label={`All (${active})`} on={!status} />
        {fixes.open > 0 && (
          <FilterChip href={href(table ? "table" : null, "fix_open")} label={`Fix requested (${fixes.open})`} on={status === "fix_open"} />
        )}
        {fixes.done > 0 && (
          <FilterChip href={href(table ? "table" : null, "fix_done")} label={`Fixed — check (${fixes.done})`} on={status === "fix_done"} />
        )}
        {Object.keys(STATUS_LABEL).map((k) =>
          counts[k] ? (
            <FilterChip key={k} href={href(table ? "table" : null, k)} label={`${STATUS_LABEL[k]} (${counts[k]})`} on={status === k} />
          ) : null
        )}
        <span className="ml-auto flex gap-3">
          <Link href={href(null)} className={!table ? "font-semibold underline" : "text-brand-ink/60"}>
            Cards
          </Link>
          <Link href={href("table")} className={table ? "font-semibold underline" : "text-brand-ink/60"}>
            Table
          </Link>
        </span>
      </div>

      {table ? (
        <DraftTable key={drafts.map((d) => d.id).join(",")} drafts={drafts} shelves={shelves} parents={parents} hauls={hauls} stores={stores} limit={limit} />
      ) : (
        <DraftGrid drafts={drafts} readyCount={counts.ready ?? 0} shelves={shelves} parents={parents} hauls={hauls} stores={stores} limit={limit} />
      )}
    </section>
  );
}

function FilterChip({ href, label, on }: { href: string; label: string; on: boolean }) {
  return (
    <Link
      href={href}
      className={`px-3 py-1 rounded-full border ${on ? "bg-brand-ink text-white border-brand-ink" : "border-brand-ink/20 hover:border-brand-ink/50"}`}
    >
      {label}
    </Link>
  );
}
