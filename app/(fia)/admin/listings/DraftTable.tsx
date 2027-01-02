"use client";

// Spreadsheet view of the listings queue: small thumbnails and the fields
// Todd adjusts most — title (wrapping), price, bin, weight, the two eBay
// store shelves, shipping profile, quantity — editable in place. Changed cells
// are highlighted; save a row, or every changed row at once. Only drafts
// that can still be edited (ready / to review / sent back) take edits.

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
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
import { LabelControl } from "./LabelControl";
import { FixRequest } from "./FixRequest";
import { HoverZoom } from "./HoverZoom";
import { SearchLinks } from "./SearchLinks";
import { WeightControl } from "./WeightControl";
import { WEIGHT_STATUSES } from "@/lib/listings/weight-input";

const FIXABLE_STATUS = new Set(["review", "sent_back", "approved"]);

const EDITABLE = new Set(["uploading", "ready", "review", "sent_back"]);
const STATUS_LABEL: Record<string, string> = {
  uploading: "Uploading",
  ready: "Ready",
  generating: "Writing",
  review: "To review",
  approved: "Approved",
  in_nifty: "In Nifty",
  published: "Published",
  sent_back: "Sent back",
  with_claude: "With Claude",
  lot_open: "Open lot",
  pooled: "In lot pool",
  sorting: "In Lot Builder",
  discarded: "Discarded",
};

type Row = {
  title: string;
  price: string;
  binSku: string;
  weightOz: string;
  shelf1: string;
  shelf2: string;
  shippingProfile: string;
  quantity: string;
};
const FIELDS: Array<keyof Row> = ["title", "price", "binSku", "weightOz", "shelf1", "shelf2", "shippingProfile", "quantity"];

const toRow = (d: DraftSummary): Row => ({
  title: d.title ?? "",
  price: d.price != null ? d.price.toFixed(2) : "",
  binSku: d.binSku ?? "",
  weightOz: d.weightOz != null ? String(d.weightOz) : "",
  shelf1: d.storeCategoryIds[0] ?? "",
  shelf2: d.storeCategoryIds[1] ?? "",
  shippingProfile: d.shippingProfile ?? "",
  quantity: String(d.quantity ?? 1),
});

type Shelf = { id: string; path: string };

export function DraftTable({
  drafts,
  shelves,
  parents = [],
  hauls = [],
}: {
  drafts: DraftSummary[];
  shelves: Shelf[];
  parents?: Shelf[];
  hauls?: Haul[];
}) {
  const router = useRouter();
  const start = useMemo(() => Object.fromEntries(drafts.map((d) => [d.id, toRow(d)])), [drafts]);
  const [rows, setRows] = useState<Record<string, Row>>(start);
  // After a save or a bulk change (router.refresh) the server values change:
  // take them for every cell that wasn't being edited, keep unsaved edits.
  const prevStart = useRef(start);
  useEffect(() => {
    const old = prevStart.current;
    prevStart.current = start;
    if (old === start) return;
    setRows((cur) => {
      const next: Record<string, Row> = {};
      for (const [id, fresh] of Object.entries(start)) {
        const mine = cur[id];
        const before = old[id];
        if (!mine || !before) {
          next[id] = fresh;
          continue;
        }
        const merged = { ...fresh };
        for (const f of FIELDS) if (mine[f] !== before[f]) merged[f] = mine[f];
        next[id] = merged;
      }
      return next;
    });
  }, [start]);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState<Set<string>>(new Set());
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const shelfPath = useMemo(() => new Map(shelves.map((c) => [c.id, c.path])), [shelves]);

  const changed = (id: string) => FIELDS.filter((f) => rows[id]?.[f] !== start[id]?.[f]);
  const dirtyIds = drafts.filter((d) => changed(d.id).length > 0).map((d) => d.id);
  const editableIds = drafts.filter((d) => EDITABLE.has(d.status)).map((d) => d.id);
  const pickableIds = drafts.filter((d) => EDITABLE.has(d.status) || d.status === "approved").map((d) => d.id);
  const weighableIds = drafts.filter((d) => WEIGHT_STATUSES.includes(d.status)).map((d) => d.id);
  // Waiting for Claude (haul, bin, weight, take back) and in Nifty (haul only)
  // can be picked too; "Select all" takes them only when nothing else is shown.
  const pickTooIds = drafts.filter((d) => d.status === "with_claude" || d.status === "in_nifty").map((d) => d.id);
  const allIds = pickableIds.length ? pickableIds : pickTooIds;
  // Discarded rows get a checkbox too (for "Restore selected"), but stay out of select-all.

  const set = (id: string, f: keyof Row) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setRows((r) => ({ ...r, [id]: { ...r[id], [f]: e.target.value } }));

  async function saveRow(id: string): Promise<boolean> {
    const fields = changed(id);
    if (!fields.length) return true;
    const r = rows[id];
    const body: Record<string, unknown> = {};
    for (const f of fields) {
      if (f === "title") body.title = r.title.replace(/\s+/g, " ").trim();
      if (f === "price") body.price = r.price.trim() ? Number(r.price.replace(/[$,]/g, "")) : null;
      if (f === "shelf1" || f === "shelf2") {
        // A parent shelf ("auto:<id>") is resolved by FIA after the save;
        // that slot keeps its old shelf until then.
        const s1 = r.shelf1.startsWith("auto:") ? start[id].shelf1 : r.shelf1;
        const s2 = r.shelf2.startsWith("auto:") ? start[id].shelf2 : r.shelf2;
        body.storeCategoryIds = [s1, s2].filter(Boolean);
      }
      if (f === "binSku") body.binSku = r.binSku;
      if (f === "weightOz") body.weightOz = r.weightOz.trim() ? Number(r.weightOz) : null;
      if (f === "quantity") body.quantity = Number(r.quantity) || 1;
      if (f === "shippingProfile") body.shippingProfile = r.shippingProfile || null;
    }
    setSaving((s) => new Set(s).add(id));
    try {
      const res = await fetch(`/api/admin/listings/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok || out.ok === false) throw new Error(out.error ?? `HTTP ${res.status}`);
      for (const [slot, v] of [r.shelf1, r.shelf2].entries()) {
        if (!v.startsWith("auto:")) continue;
        const a = await fetch("/api/admin/listings/bulk", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "auto_shelf", ids: [id], parent: v.slice(5), slot }),
        });
        const ao = await a.json().catch(() => ({}));
        if (!a.ok) throw new Error(ao.error ?? `HTTP ${a.status}`);
        if (ao.failed) throw new Error(`FIA couldn't pick a subcategory: ${ao.picks?.[0]?.error ?? "unknown"}`);
      }
      setErrors((e) => {
        const n = { ...e };
        delete n[id];
        return n;
      });
      return true;
    } catch (err) {
      setErrors((e) => ({ ...e, [id]: (err as Error).message }));
      return false;
    } finally {
      setSaving((s) => {
        const n = new Set(s);
        n.delete(id);
        return n;
      });
    }
  }

  async function saveAll() {
    setMsg(null);
    let ok = 0;
    for (const id of dirtyIds) if (await saveRow(id)) ok++;
    setMsg(`Saved ${ok} of ${dirtyIds.length}.`);
    router.refresh();
  }

  const toggle = (id: string) =>
    setPicked((p) => {
      const n = new Set(p);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const cell = "border border-transparent rounded px-1.5 py-1 w-full bg-transparent hover:border-brand-ink/20 focus:border-brand-ink/50 focus:bg-white";
  const dirty = (id: string, f: keyof Row) => (rows[id]?.[f] !== start[id]?.[f] ? " bg-amber-50 border-amber-300" : "");

  return (
    <>
      <div className="flex flex-wrap items-center gap-4 mb-4">
        <button
          type="button"
          onClick={saveAll}
          disabled={!dirtyIds.length || saving.size > 0}
          className="text-sm px-4 py-2 rounded font-medium bg-brand-ink text-white disabled:opacity-40"
        >
          {saving.size ? "Saving… (FIA picks take a moment)" : `Save all changes (${dirtyIds.length})`}
        </button>
        {dirtyIds.length > 0 && (
          <button type="button" onClick={() => setRows(start)} className="text-sm underline text-brand-ink/60">
            Undo unsaved changes
          </button>
        )}
        {msg && <span className="text-sm text-brand-ink/70">{msg}</span>}
        <span className="text-xs text-brand-ink/50 ml-auto">Grey weight with * = assumed by the writer; type one to set it.</span>
      </div>
      <div className="mb-3">
        <ApproveControl drafts={drafts} picked={picked} onDone={() => setPicked(new Set())} />
      </div>
      <div className="mb-3">
        <LabelControl
          selected={drafts.filter((d) => picked.has(d.id) && (d.title || d.titleHint)).map((d) => d.id)}
          shown={drafts.filter((d) => d.status !== "discarded" && (d.title || d.titleHint)).map((d) => d.id)}
        />
      </div>
      <div className="mb-3">
        <DiscardControl drafts={drafts} picked={picked} onDone={() => setPicked(new Set())} />
      </div>
      <div className="mb-3">
        <TakeBackControl drafts={drafts} picked={picked} onDone={() => setPicked(new Set())} />
      </div>
      <div className="mb-4">
        <FixRequest
          compact
          ids={drafts.filter((d) => picked.has(d.id) && FIXABLE_STATUS.has(d.status) && !!d.title).map((d) => d.id)}
          onDone={() => setPicked(new Set())}
        />
      </div>
      <div className="mb-4">
        <MinPriceControl selected={Array.from(picked).filter((id) => editableIds.includes(id))} shown={editableIds} />
      </div>
      <div className="mb-4">
        <PriceAdjustControl drafts={drafts} selected={Array.from(picked).filter((id) => editableIds.includes(id))} shown={editableIds} />
      </div>
      <div className="mb-4">
        <WeightControl drafts={drafts} selected={weighableIds.filter((id) => picked.has(id))} shown={weighableIds} />
      </div>
      <div className="mb-4">
        <BinControl selected={Array.from(picked)} shown={pickableIds} />
      </div>
      <div className="mb-4">
        <HaulControl selected={Array.from(picked)} shown={weighableIds} hauls={hauls} />
      </div>
      <div className="mb-4">
        <ShelfControl selected={Array.from(picked).filter((id) => editableIds.includes(id))} shown={editableIds} shelves={shelves} parents={parents} />
      </div>

      <div className="overflow-x-auto bg-white border border-brand-ink/10 rounded-lg">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-brand-ink/60 border-b border-brand-ink/10">
              <th className="p-2">
                <input
                  type="checkbox"
                  aria-label="Select all"
                  checked={allIds.length > 0 && allIds.every((id) => picked.has(id))}
                  onChange={(e) => setPicked(e.target.checked ? new Set(allIds) : new Set())}
                />
              </th>
              <th className="p-2"></th>
              <th className="p-2 min-w-[24rem]">Title</th>
              <th className="p-2">Price</th>
              <th className="p-2">Bin / SKU</th>
              <th className="p-2" title="* = assumed by the writer">Weight oz*</th>
              <th className="p-2 min-w-[16rem]">Store shelves</th>
              <th className="p-2">Shipping</th>
              <th className="p-2">Qty</th>
              <th className="p-2">Status</th>
              <th className="p-2"></th>
            </tr>
          </thead>
          <tbody>
            {drafts.map((d) => {
              const r = rows[d.id];
              const ed = EDITABLE.has(d.status);
              const n = changed(d.id).length;
              return (
                <tr key={d.id} className="border-t border-brand-ink/5 align-top">
                  <td className="p-2">
                    {(ed || ["approved", "discarded", "with_claude", "in_nifty"].includes(d.status)) && <input type="checkbox" checked={picked.has(d.id)} onChange={() => toggle(d.id)} />}
                  </td>
                  <td className="p-2 w-14 min-w-[3.5rem]">
                    {/* Fixed size: the site's global img max-width:100% let the
                        table squeeze this column to a sliver. */}
                    <HoverZoom src={d.cover} className="block w-12 h-12">
                      <Link href={`/admin/listings/${d.id}`} className="block w-12 h-12" title="Open the draft">
                        {d.cover ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={d.cover}
                            alt=""
                            loading="lazy"
                            style={{ width: 48, height: 48, maxWidth: "none" }}
                            className="block object-cover rounded border border-brand-ink/10"
                          />
                        ) : (
                          <span className="block w-12 h-12 rounded bg-brand-ink/5" />
                        )}
                      </Link>
                    </HoverZoom>
                  </td>
                  <td className="p-1">
                    {ed ? (
                      <textarea
                        value={r.title}
                        onChange={set(d.id, "title")}
                        maxLength={80}
                        rows={2}
                        placeholder={d.titleHint ?? ""}
                        className={cell + " resize-none leading-snug" + dirty(d.id, "title")}
                      />
                    ) : (
                      <span className="block px-1.5 py-1">{d.title ?? d.titleHint ?? "Untitled"}</span>
                    )}
                    <span className="block px-1.5 text-[10px] text-brand-ink/40">
                      {r.title.length}/80
                      {d.confidence != null && <> · {Math.round(d.confidence * 100)}%</>}
                      {d.tier && <> · {d.tier}</>}
                    </span>
                    <SearchLinks key={d.searchTerms?.at} id={d.id} initial={d.searchTerms} title={r.title} compact />
                  </td>
                  <td className="p-1 min-w-[6rem]">
                    <input value={r.price} onChange={set(d.id, "price")} disabled={!ed} inputMode="decimal" className={cell + " text-right" + dirty(d.id, "price")} />
                    {d.poshmarkPrice != null && <span className="block px-1.5 text-[10px] text-brand-ink/40">Poshmark ${d.poshmarkPrice}</span>}
                  </td>
                  <td className="p-1 min-w-[8rem]">
                    <input value={r.binSku} onChange={set(d.id, "binSku")} disabled={!ed} className={cell + " font-mono" + dirty(d.id, "binSku")} />
                    {d.haul && (
                      <span className="block px-1.5 text-[10px] leading-tight text-brand-ink/50 max-w-[10rem]" title={d.haul}>
                        Haul: {haulTitle(hauls, d.haul)}
                      </span>
                    )}
                  </td>
                  <td className="p-1 min-w-[5rem]">
                    <input
                      value={r.weightOz}
                      onChange={set(d.id, "weightOz")}
                      disabled={!ed}
                      inputMode="decimal"
                      placeholder={d.assumedWeightOz != null ? `${d.assumedWeightOz}*` : ""}
                      title={d.assumedWeightOz != null && !r.weightOz ? "* assumed by the writer — type a weight to set it" : undefined}
                      className={cell + dirty(d.id, "weightOz")}
                    />
                  </td>
                  <td className="p-1">
                    {(["shelf1", "shelf2"] as const).map((f, k) => (
                      <select
                        key={f}
                        value={r[f]}
                        onChange={set(d.id, f)}
                        disabled={!ed}
                        title={shelfPath.get(r[f]) ?? ""}
                        className={cell + " text-xs" + (k ? " mt-1" : "") + dirty(d.id, f)}
                      >
                        <option value="">{k ? "— second shelf —" : "— first shelf —"}</option>
                        {r[f] && !r[f].startsWith("auto:") && !shelfPath.has(r[f]) && <option value={r[f]}>{r[f]} (not in store list)</option>}
                        {parents.length > 0 && (
                          <optgroup label="FIA picks the subcategory">
                            {parents.map((o) => (
                              <option key={o.id} value={`auto:${o.id}`}>
                                {o.path} › (FIA picks)
                              </option>
                            ))}
                          </optgroup>
                        )}
                        <optgroup label="Shelves">
                          {shelves.map((o) => (
                            <option key={o.id} value={o.id}>
                              {o.path}
                            </option>
                          ))}
                        </optgroup>
                      </select>
                    ))}
                  </td>
                  <td className="p-1 w-32">
                    <select value={r.shippingProfile} onChange={set(d.id, "shippingProfile")} disabled={!ed} className={cell + dirty(d.id, "shippingProfile")}>
                      <option value="">—</option>
                      <option value="envelope">Envelope</option>
                      <option value="calculated">Calculated</option>
                      <option value="media">Media Mail</option>
                    </select>
                  </td>
                  <td className="p-1 w-14">
                    <input value={r.quantity} onChange={set(d.id, "quantity")} disabled={!ed} inputMode="numeric" className={cell + dirty(d.id, "quantity")} />
                  </td>
                  <td className="p-2 text-xs whitespace-nowrap text-brand-ink/70">
                    {STATUS_LABEL[d.status] ?? d.status}
                    {d.lotOf && (
                      <span
                        className={`block mt-1 w-fit rounded px-1.5 py-0.5 font-bold text-white ${d.fromPool ? "bg-fuchsia-700" : "bg-purple-700"}`}
                        title={d.fromPool ? "A lot built from the lot pool" : "Claude combined these drafts into one lot"}
                      >
                        {d.fromPool ? "POOL LOT" : "LOT"} of {d.lotOf}
                      </span>
                    )}
                    {d.fixState && (
                      <a
                        href={`/admin/listings/${d.id}`}
                        className={`block mt-1 w-fit rounded px-1.5 py-0.5 font-bold text-white ${d.fixState === "open" ? "bg-orange-600" : "bg-green-700"}`}
                        title={d.fixState === "open" ? "Waiting for Claude to fix it" : "Claude fixed it — check the before/after"}
                      >
                        {d.fixState === "open" ? "FIX REQUESTED" : "FIXED — CHECK"}
                      </a>
                    )}
                  </td>
                  <td className="p-2 whitespace-nowrap">
                    {n > 0 && (
                      <button
                        type="button"
                        onClick={async () => {
                          if (await saveRow(d.id)) router.refresh();
                        }}
                        disabled={saving.has(d.id)}
                        className="text-xs px-2 py-1 rounded bg-brand-ink text-white disabled:opacity-40"
                      >
                        {saving.has(d.id) ? "…" : "Save"}
                      </button>
                    )}
                    {(d.title || d.titleHint) && (
                      <a href={`/admin/labels/print?k=d:${d.id}`} target="_blank" rel="noreferrer" title="Print a DYMO label" className="block mt-1 text-xs underline">
                        Label
                      </a>
                    )}
                    {errors[d.id] && <span className="block text-xs text-red-800 max-w-[10rem]">{errors[d.id]}</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {drafts.length === 0 && <p className="text-sm text-brand-ink/60 mt-4">Nothing here yet.</p>}
    </>
  );
}
