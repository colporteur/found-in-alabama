"use client";

// The listings queue grid (Phase LIST-2): draft cards, checkboxes on drafts
// waiting for review, bulk approve, and "Write all ready", which runs the
// writer on every ready draft two at a time from this page. Nothing here
// publishes.

import Link from "next/link";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { DraftSummary } from "@/lib/listings/drafts";
import { MinPriceControl } from "./MinPriceControl";
import { PriceAdjustControl } from "./PriceAdjustControl";
import { BinControl } from "./BinControl";
import { HaulControl, haulTitle, type Haul } from "./HaulControl";
import { TakeBackControl } from "./TakeBackControl";
import { ShelfControl } from "./ShelfControl";
import { ApproveControl } from "./ApproveControl";
import { DiscardControl } from "./DiscardControl";
import { SelectTools, useSelection } from "./SelectTools";
import { activeFilters, canPick, type Stores } from "./select-filter";
import { LabelControl } from "./LabelControl";
import { FixRequest } from "./FixRequest";
import { HoverZoom } from "./HoverZoom";
import { SearchLinks } from "./SearchLinks";
import { WeightCell, WeightControl } from "./WeightControl";
import { WEIGHT_STATUSES } from "@/lib/listings/weight-input";

const FIXABLE_STATUS = new Set(["review", "sent_back", "approved"]);

const PICKABLE = new Set(["ready", "review", "sent_back", "uploading"]);
const WEIGHABLE = new Set(WEIGHT_STATUSES);
const SELECTABLE = new Set([...Array.from(PICKABLE), "approved"]);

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

const SOURCE_LABEL: Record<string, string> = {
  scans: "Scans",
  scanroom: "Scanroom",
  photoxfer: "PhotoXfer",
  estate: "Estate Sorter",
  manual: "Manual",
};

const SHIP_LABEL: Record<string, { label: string; cls: string }> = {
  envelope: { label: "Envelope", cls: "bg-sky-100 text-sky-900" },
  calculated: { label: "Calculated", cls: "bg-amber-100 text-amber-900" },
  media: { label: "Media Mail", cls: "bg-emerald-100 text-emerald-900" },
};

/** Shipping selection and weight, to check at a glance. Same values and "*"
 *  as the table view. The weight can be changed right here. */
function ShipLine({
  d,
  ...edit
}: {
  d: DraftSummary;
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
  onNext: () => void;
}) {
  const ship = d.shippingProfile ? SHIP_LABEL[d.shippingProfile] ?? { label: d.shippingProfile, cls: "bg-brand-ink/10" } : null;
  const chip = "rounded px-1.5 py-0.5 font-semibold";
  const missing = "bg-red-100 text-red-900";
  const written = !!(d.title || d.shippingProfile);
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs">
      {written && <span className={`${chip} ${ship?.cls ?? missing}`}>{ship?.label ?? "No shipping set"}</span>}
      <WeightCell d={d} editable={WEIGHABLE.has(d.status)} {...edit} />
    </div>
  );
}

export function DraftGrid({
  drafts: all,
  stores,
  limit,
  readyCount: everyReady,
  shelves,
  parents = [],
  hauls = [],
}: {
  hauls?: Haul[];
  drafts: DraftSummary[];
  stores: Stores;
  /** How many drafts the page loads at most. */
  limit: number;
  readyCount: number;
  shelves: Array<{ id: string; path: string }>;
  parents?: Array<{ id: string; path: string }>;
}) {
  const router = useRouter();
  // Everything below works on the drafts the filters show.
  const sel = useSelection(all, stores);
  const { visible: drafts, picked, setPicked, toggle } = sel;
  // "All ready" means every ready draft there is, so it's offered only unfiltered.
  const readyCount = activeFilters(sel.inUse) ? 0 : everyReady;
  const [lots, setLots] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [run, setRun] = useState<{ done: number; failed: number; total: number; spent: number } | null>(null);
  const stop = useRef(false);
  /** The card whose weight boxes are open. */
  const [weighing, setWeighing] = useState<string | null>(null);
  const weighable = drafts.filter((d) => WEIGHABLE.has(d.status)).map((d) => d.id);

  const reviewable = drafts.filter((d) => d.status === "review");

  /** Drafts picked on the page that the writer / Claude can take. */
  const pickedToWrite = drafts.filter((d) => picked.has(d.id) && (d.status === "ready" || d.status === "sent_back")).map((d) => d.id);
  const pickedForClaude = drafts
    .filter((d) => picked.has(d.id) && ["ready", "review", "sent_back", "with_claude"].includes(d.status) && !(d.status === "with_claude" && d.lotOf))
    .map((d) => d.id);
  const pickedWaiting = drafts.filter((d) => picked.has(d.id) && d.status === "with_claude").length;

  async function writeAll(only?: string[]) {
    setMsg(null);
    let ids: string[] = only ?? [];
    if (!only) {
      const res = await fetch("/api/admin/listings/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "writable" }),
      });
      const out = (await res.json().catch(() => ({}))) as { ids?: string[]; error?: string };
      ids = out.ids ?? [];
      if (!res.ok || ids.length === 0) {
        setMsg(out.error ?? "Nothing ready to write.");
        return;
      }
    }
    if (ids.length === 0) {
      setMsg("Nothing picked that can be written.");
      return;
    }
    stop.current = false;
    const state = { done: 0, failed: 0, total: ids.length, spent: 0 };
    setRun({ ...state });
    const queue = [...ids];
    const worker = async () => {
      while (queue.length && !stop.current) {
        const id = queue.shift()!;
        try {
          const r = await fetch(`/api/admin/listings/${id}/generate`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ tier: "auto" }),
          });
          const o = (await r.json().catch(() => ({}))) as { ok?: boolean; costUsd?: number };
          if (r.ok && o.ok) {
            state.done++;
            state.spent += Number(o.costUsd ?? 0);
          } else state.failed++;
        } catch {
          state.failed++;
        }
        setRun({ ...state });
      }
    };
    await Promise.all([worker(), worker()]);
    setMsg(
      `${stop.current ? "Stopped. " : ""}Wrote ${state.done}${state.failed ? `, ${state.failed} failed (open them to see why)` : ""} · $${state.spent.toFixed(2)}`
    );
    setRun(null);
    if (only) setPicked([]);
    router.refresh();
  }

  async function sendReadyToClaude(only?: string[]) {
    setMsg(null);
    const res = await fetch("/api/admin/listings/claude", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(only ? { action: "send", ids: only, lots } : { action: "send_ready", lots }),
    });
    const out = (await res.json().catch(() => ({}))) as { sent?: number; skipped?: number; error?: string };
    if (!res.ok) {
      setMsg(out.error ?? `HTTP ${res.status}`);
      return;
    }
    setMsg(
      `Sent ${out.sent ?? 0} to Claude${lots ? " (it may combine lots)" : ""}. In the Claude app, with FIA on, say "write my waiting FIA listings".`
    );
    if (only) setPicked([]);
    router.refresh();
  }

  const btn = "text-sm px-3 py-2 rounded font-medium disabled:opacity-50";

  return (
    <>
      <SelectTools sel={sel} hauls={hauls} statusLabel={STATUS_LABEL} limit={limit} />
      <div className="flex flex-wrap items-center gap-3 mb-6">
        {pickedToWrite.length > 0 && !run && (
          <button type="button" onClick={() => writeAll(pickedToWrite)} className={`${btn} bg-brand-earth text-white hover:bg-brand-earth/80`}>
            Write selected ({pickedToWrite.length})
          </button>
        )}
        {pickedForClaude.length > 0 && !run && (
          <button
            type="button"
            onClick={() => sendReadyToClaude(pickedForClaude)}
            className={`${btn} border border-brand-earth text-brand-earth hover:bg-brand-earth/10`}
          >
            {pickedWaiting === pickedForClaude.length ? "Send again to Claude" : "Send selected to Claude"} ({pickedForClaude.length})
          </button>
        )}
        {readyCount > 0 && !run && (
          <button type="button" onClick={() => writeAll()} className={`${btn} bg-brand-earth text-white hover:bg-brand-earth/80`}>
            Write all ready ({readyCount})
          </button>
        )}
        {readyCount > 0 && !run && (
          <button type="button" onClick={() => sendReadyToClaude()} className={`${btn} border border-brand-earth text-brand-earth hover:bg-brand-earth/10`}>
            Send all ready to Claude
          </button>
        )}
        {(pickedForClaude.length > 0 || readyCount > 0) && !run && (
          <label
            className="flex items-center gap-1 text-xs text-brand-ink/80"
            title="Claude may merge pieces from this send into one lot listing (photos, cover from the fronts, one bin). You can split a lot again from its page."
          >
            <input type="checkbox" checked={lots} onChange={(e) => setLots(e.target.checked)} /> Combine lots when price and shared affinity make
            market sense
          </label>
        )}
        {run && (
          <>
            <span className="text-sm">
              Writing {run.done + run.failed} of {run.total}… ${run.spent.toFixed(2)} so far
            </span>
            <button type="button" onClick={() => (stop.current = true)} className={`${btn} border border-brand-ink/20`}>
              Stop after current
            </button>
          </>
        )}
        {reviewable.length > 0 && (
          <>
            <button
              type="button"
              onClick={() => setPicked(reviewable.filter((d) => (d.confidence ?? 0) >= 0.8).map((d) => d.id))}
              className={`${btn} border border-brand-ink/20`}
            >
              Pick confident (≥ 80%)
            </button>
          </>
        )}
        {msg && <span className="text-sm text-brand-ink/70">{msg}</span>}
      </div>
      <div className="mb-3">
        <ApproveControl drafts={drafts} picked={picked} onDone={() => setPicked([])} />
      </div>
      <div className="mb-3">
        <LabelControl
          selected={drafts.filter((d) => picked.has(d.id) && (d.title || d.titleHint)).map((d) => d.id)}
          shown={drafts.filter((d) => d.status !== "discarded" && (d.title || d.titleHint)).map((d) => d.id)}
        />
      </div>
      <div className="mb-3">
        <DiscardControl drafts={drafts} picked={picked} onDone={() => setPicked([])} />
      </div>
      <div className="mb-3">
        <TakeBackControl drafts={drafts} picked={picked} onDone={() => setPicked([])} />
      </div>
      <div className="mb-3">
        <FixRequest
          compact
          ids={drafts.filter((d) => picked.has(d.id) && FIXABLE_STATUS.has(d.status) && !!d.title).map((d) => d.id)}
          onDone={() => setPicked([])}
        />
      </div>
      <div className="mb-6">
        <MinPriceControl selected={Array.from(picked)} shown={drafts.filter((d) => PICKABLE.has(d.status)).map((d) => d.id)} />
      </div>
      <div className="mb-6 -mt-4">
        <PriceAdjustControl
          drafts={drafts}
          selected={drafts.filter((d) => picked.has(d.id) && PICKABLE.has(d.status)).map((d) => d.id)}
          shown={drafts.filter((d) => PICKABLE.has(d.status)).map((d) => d.id)}
        />
      </div>
      <div className="mb-6 -mt-4">
        <WeightControl drafts={drafts} selected={weighable.filter((id) => picked.has(id))} shown={weighable} />
      </div>
      <div className="mb-6 -mt-4">
        <BinControl selected={Array.from(picked)} shown={drafts.filter((d) => SELECTABLE.has(d.status)).map((d) => d.id)} />
      </div>
      <div className="mb-6 -mt-4">
        <HaulControl selected={Array.from(picked)} shown={weighable} hauls={hauls} />
      </div>
      <div className="mb-6 -mt-4">
        <ShelfControl selected={Array.from(picked)} shown={drafts.filter((d) => PICKABLE.has(d.status)).map((d) => d.id)} shelves={shelves} parents={parents} />
      </div>

      {drafts.length === 0 ? (
        <p className="text-sm text-brand-ink/60">{all.length ? "No listing matches the filters." : "Nothing here yet."}</p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {drafts.map((d) => (
            <div
              key={d.id}
              className={`relative bg-white border rounded-lg overflow-hidden hover:border-brand-ink/40 ${
                picked.has(d.id) ? "border-green-800 ring-2 ring-green-800/30" : "border-brand-ink/15"
              }`}
            >
              {canPick(d) && (
                <label className="select-none absolute top-2 left-2 z-10 bg-white/90 rounded px-1.5 py-1 flex items-center gap-1 text-xs">
                  <input type="checkbox" checked={picked.has(d.id)} onChange={(e) => toggle(d.id, (e.nativeEvent as MouseEvent).shiftKey)} /> pick
                </label>
              )}
              {d.lotOf && (
                <span
                  className={`absolute top-9 right-2 z-10 rounded px-1.5 py-0.5 text-xs font-bold text-white ${d.fromPool ? "bg-fuchsia-700 ring-2 ring-fuchsia-300" : "bg-purple-700"}`}
                  title={d.fromPool ? "A lot built from the lot pool — pieces pulled from LOTPOOL (and any still-listed candidates)" : "Claude combined these drafts into one lot — give it a careful look"}
                >
                  {d.fromPool ? "POOL LOT" : "LOT"} of {d.lotOf}
                </span>
              )}
              {d.fixState && (
                <span
                  className={`absolute top-9 left-2 z-10 rounded px-1.5 py-0.5 text-xs font-bold text-white ${d.fixState === "open" ? "bg-orange-600" : "bg-green-700"}`}
                  title={d.fixState === "open" ? "Waiting for Claude to fix it" : "Claude fixed it — check the before/after on its page"}
                >
                  {d.fixState === "open" ? "FIX REQUESTED" : "FIXED — CHECK"}
                </span>
              )}
              {d.confidence != null && (
                <span
                  className={`absolute top-2 right-2 z-10 rounded px-1.5 py-0.5 text-xs font-medium ${
                    d.confidence >= 0.8 ? "bg-green-100 text-green-900" : d.confidence >= 0.6 ? "bg-yellow-100 text-yellow-900" : "bg-red-100 text-red-900"
                  }`}
                >
                  {Math.round(d.confidence * 100)}%
                </span>
              )}
              <Link href={`/admin/listings/${d.id}`} className="block">
                <HoverZoom src={d.cover}>
                  <div className="aspect-square bg-brand-ink/5 flex items-center justify-center overflow-hidden">
                    {d.cover ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={d.cover} alt="" className="object-contain w-full h-full" />
                    ) : (
                      <span className="text-xs text-brand-ink/40">
                        {d.photos} photo{d.photos === 1 ? "" : "s"}
                      </span>
                    )}
                  </div>
                </HoverZoom>
                <div className="p-3 text-sm">
                  <p className="font-medium line-clamp-2">{d.title ?? d.titleHint ?? "Untitled item"}</p>
                  <p className="text-xs text-brand-ink/60 mt-1">
                    {STATUS_LABEL[d.status] ?? d.status} · {SOURCE_LABEL[d.source] ?? d.source}
                    {d.binSku && <> · bin {d.binSku}</>}
                    {d.price != null && <> · ${d.price.toFixed(2)}</>}
                    {d.tier && <> · {d.tier}</>}
                  </p>
                  {d.haul && <p className="text-xs text-brand-ink/60 mt-0.5 truncate" title={d.haul}>Haul: {haulTitle(hauls, d.haul)}</p>}
                </div>
              </Link>
              <div className="px-3 pb-3 -mt-1.5 text-sm">
                <ShipLine
                  d={d}
                  open={weighing === d.id}
                  onOpen={() => setWeighing(d.id)}
                  onClose={() => setWeighing((w) => (w === d.id ? null : w))}
                  onNext={() => setWeighing(weighable[weighable.indexOf(d.id) + 1] ?? null)}
                />
                <SearchLinks key={d.searchTerms?.at} id={d.id} initial={d.searchTerms} title={d.title ?? ""} compact />
                {d.generationError && d.status !== "generating" && (
                  <p className="text-xs text-red-800 mt-1 line-clamp-2">Write failed: {d.generationError}</p>
                )}
                {(d.title || d.titleHint) && (
                  <a href={`/admin/labels/print?k=d:${d.id}`} target="_blank" rel="noreferrer" className="inline-block text-xs underline mt-1">
                    DYMO label
                  </a>
                )}
                {d.sourceLabel && <p className="text-xs text-brand-ink/40 mt-1 truncate">{d.sourceLabel}</p>}
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
