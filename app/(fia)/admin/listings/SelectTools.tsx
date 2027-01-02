"use client";

// Selection tools for the Listings page (cards and table): pick all shown,
// the first or last N, or swap the picks; and filters that narrow what's
// shown. Bulk actions only ever touch drafts that are shown: a pick hidden
// by a filter is kept, but waits until the filter is off.

import { useEffect, useMemo, useRef, useState } from "react";
import { SITES, type SiteKey } from "@/lib/sites";
import { haulTitle, type Haul } from "./HaulControl";
import { NEEDS, NO_FILTERS, NONE, SURE, activeFilters, applyFilters, canPick, menuValues, type FilterDraft, type Filters, type Menu, type Stores } from "./select-filter";

// Kept for this browser tab, so opening a draft and coming back (or a list
// that changed after approving) doesn't lose the filters.
const KEY = "fia-listings-filters";

export type Selection<D> = ReturnType<typeof useSelection<D & FilterDraft>>;

export function useSelection<D extends FilterDraft>(all: D[], stores: Stores) {
  const [filters, setAll] = useState<Filters>(NO_FILTERS);
  const [raw, setRaw] = useState<Set<string>>(new Set());
  const last = useRef<string | null>(null);
  useEffect(() => {
    try {
      const was = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as Record<string, unknown> | null;
      if (was) setAll(Object.fromEntries(Object.entries(NO_FILTERS).map(([k]) => [k, typeof was[k] === "string" ? was[k] : ""])) as Filters);
    } catch {
      // No storage in this browser: filters just start empty.
    }
  }, []);
  const setFilters = (f: Filters) => {
    setAll(f);
    try {
      sessionStorage.setItem(KEY, JSON.stringify(f));
    } catch {
      // Same.
    }
  };
  // On a one-status page the status menu is hidden, so it doesn't count.
  const oneStatus = new Set(all.map((d) => d.status)).size < 2;
  const inUse = useMemo(() => (oneStatus ? { ...filters, status: "" } : filters), [filters, oneStatus]);
  const visible = useMemo(() => applyFilters(all, inUse, stores), [all, inUse, stores]);
  const pickable = useMemo(() => visible.filter(canPick).map((d) => d.id), [visible]);
  const picked = useMemo(() => new Set(pickable.filter((id) => raw.has(id))), [pickable, raw]);
  const hiddenPicks = all.filter((d) => raw.has(d.id) && !picked.has(d.id)).length;

  /** Set the picks among the shown drafts; picks a filter hides stay. */
  const setPicked = (ids: Iterable<string>) =>
    setRaw((r) => {
      const here = new Set(pickable);
      return new Set([...Array.from(r).filter((id) => !here.has(id)), ...Array.from(ids)]);
    });
  /** One box; with Shift, every box from the last one clicked to this one. */
  const toggle = (id: string, shift = false) => {
    const on = !picked.has(id);
    const a = last.current ? pickable.indexOf(last.current) : -1;
    const b = pickable.indexOf(id);
    const ids = shift && a >= 0 && b >= 0 ? pickable.slice(Math.min(a, b), Math.max(a, b) + 1) : [id];
    last.current = id;
    setRaw((r) => {
      const n = new Set(r);
      for (const x of ids) if (on) n.add(x);
      else n.delete(x);
      return n;
    });
  };
  return { all, stores, filters, inUse, setFilters, visible, pickable, picked, hiddenPicks, setPicked, toggle, clearAll: () => setRaw(new Set()) };
}

const SHIP: Record<string, string> = { envelope: "Envelope", calculated: "Calculated", media: "Media Mail" };
const SOURCE: Record<string, string> = { scans: "Scans", scanroom: "Scanroom", photoxfer: "PhotoXfer", estate: "Estate Sorter", manual: "Manual" };
const dayLabel = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });

export function SelectTools<D extends FilterDraft>({ sel, hauls, statusLabel, limit }: { sel: Selection<D>; hauls: Haul[]; statusLabel: Record<string, string>; limit: number }) {
  const [count, setCount] = useState("");
  const { all, stores, filters: f, inUse, setFilters, visible, pickable, picked, hiddenPicks, setPicked, clearAll } = sel;
  const n = Math.floor(Number(count));
  const ok = count.trim() !== "" && Number.isFinite(n) && n > 0;
  const on = activeFilters(inUse);

  const label: Record<Menu, { all: string; of: (v: string) => string }> = {
    status: { all: "Any status", of: (v) => statusLabel[v] ?? v },
    store: { all: "Any store", of: (v) => (v === NONE ? "No store category yet" : SITES[v as SiteKey]?.name ?? v) },
    kind: { all: "Singles and lots", of: (v) => (v === "lot" ? "Lots" : "Singles") },
    haul: { all: "Any haul", of: (v) => (v === NONE ? "No haul" : haulTitle(hauls, v)) },
    bin: { all: "Any bin", of: (v) => (v === NONE ? "No bin" : v) },
    from: { all: "Sent from anywhere", of: (v) => SOURCE[v] ?? v },
    day: { all: "Added any day", of: dayLabel },
    ship: { all: "Any shipping", of: (v) => (v === NONE ? "No shipping set" : SHIP[v] ?? v) },
  };
  const btn = "text-sm px-3 py-1.5 rounded border border-brand-ink/20 bg-white hover:border-brand-ink/50 disabled:opacity-40";
  const field = "text-sm border rounded px-2 py-1.5 bg-white max-w-[14rem]";
  const lit = (v: string) => (v ? " border-brand-earth ring-1 ring-brand-earth" : " border-brand-ink/20");
  const set = (k: keyof Filters) => (e: { target: { value: string } }) => setFilters({ ...f, [k]: e.target.value });

  const menu = (m: Menu) => {
    const values = menuValues(all, m, stores);
    if (f[m] && !values.some(([v]) => v === f[m])) values.push([f[m], 0]);
    if (m === "status" ? values.length < 2 || inUse.status !== f.status : values.length < 2 && !f[m]) return null;
    if (m === "bin" || m === "haul" || m === "from") values.sort((a, b) => label[m].of(a[0]).localeCompare(label[m].of(b[0]), "en", { numeric: true }));
    return (
      <select key={m} value={f[m]} onChange={set(m)} aria-label={label[m].all} className={field + lit(f[m])}>
        <option value="">{label[m].all}</option>
        {values.map(([v, c]) => (
          <option key={v} value={v}>
            {label[m].of(v)} ({c})
          </option>
        ))}
      </select>
    );
  };

  return (
    <div className="mb-6 rounded-lg border border-brand-ink/15 bg-brand-ink/5 p-3 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <b className="text-sm mr-1">Pick</b>
        <button type="button" className={btn} disabled={!pickable.length} onClick={() => setPicked(pickable)}>
          All shown ({pickable.length})
        </button>
        <form
          className="flex items-center gap-1"
          onSubmit={(e) => {
            e.preventDefault();
            if (ok) setPicked(pickable.slice(0, n));
          }}
        >
          <input value={count} onChange={(e) => setCount(e.target.value)} inputMode="numeric" placeholder="25" aria-label="How many to pick" className="w-16 text-sm border border-brand-ink/20 rounded px-2 py-1.5" />
          <button type="submit" className={btn} disabled={!ok || !pickable.length}>
            First {ok ? n : "…"}
          </button>
          <button type="button" className={btn} disabled={!ok || !pickable.length} onClick={() => setPicked(pickable.slice(-n))}>
            Last {ok ? n : "…"}
          </button>
        </form>
        <button type="button" className={btn} disabled={!pickable.length} onClick={() => setPicked(pickable.filter((id) => !picked.has(id)))} title="Pick what isn't picked, and unpick what is">
          Swap
        </button>
        <button type="button" className={btn} disabled={!picked.size && !hiddenPicks} onClick={clearAll}>
          None
        </button>
        <span className="text-sm font-semibold ml-1">{picked.size} picked</span>
        {hiddenPicks > 0 && <span className="text-xs text-brand-ink/70">+ {hiddenPicks} hidden by the filters (nothing is done to those while hidden)</span>}
        <span className="text-xs text-brand-ink/50 ml-auto">Shift-click a second box to pick everything between.</span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <b className="text-sm mr-1">Show</b>
        <input value={f.words} onChange={set("words")} placeholder="Title words" aria-label="Title words" className={`${field} w-36${lit(f.words)}`} />
        {(["status", "store", "kind", "haul", "bin", "from", "day", "ship"] as Menu[]).map(menu)}
        <select value={f.needs} onChange={set("needs")} aria-label="Missing something" className={field + lit(f.needs)}>
          <option value="">Missing or needs…</option>
          {Object.entries(NEEDS).map(([k, v]) => {
            const c = all.filter(v.test).length;
            return c || f.needs === k ? (
              <option key={k} value={k}>
                {v.label} ({c})
              </option>
            ) : null;
          })}
        </select>
        <select value={f.sure} onChange={set("sure")} aria-label="Writer's confidence" className={field + lit(f.sure)}>
          <option value="">Any confidence</option>
          {Object.entries(SURE).map(([k, v]) => (
            <option key={k} value={k}>
              {v.label} ({all.filter((d) => d.confidence != null && v.test(d.confidence)).length})
            </option>
          ))}
        </select>
        <span className="flex items-center gap-1 text-sm">
          $
          <input value={f.min} onChange={set("min")} inputMode="decimal" placeholder="min" aria-label="Lowest price" className={`${field} w-16${lit(f.min)}`} />
          to
          <input value={f.max} onChange={set("max")} inputMode="decimal" placeholder="max" aria-label="Highest price" className={`${field} w-16${lit(f.max)}`} />
        </span>
      </div>
      {(on > 0 || all.length >= limit) && (
        <p className="text-sm">
          {on > 0 && (
            <>
              <b>
                Showing {visible.length} of {all.length}.
              </b>{" "}
              <button type="button" onClick={() => setFilters(NO_FILTERS)} className="underline">
                Clear filters
              </button>{" "}
            </>
          )}
          {all.length >= limit && <span className="text-xs text-brand-ink/60">This page loads the newest {limit}; older ones aren&apos;t counted here.</span>}
        </p>
      )}
    </div>
  );
}
