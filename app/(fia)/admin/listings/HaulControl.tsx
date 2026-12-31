"use client";

// Bulk haul (Dec 30, 2026): tie every chosen draft to one of the journal
// hauls, correct a wrong one, or clear it. By default only drafts with no
// haul change. The haul goes first in Nifty's Private Notes when a draft is
// sent; for drafts already in Nifty the note there has to be fixed by hand.

import { useState } from "react";
import { useRouter } from "next/navigation";

export type Haul = { slug: string; title: string; date: string };
export const haulTitle = (hauls: Haul[], slug: string) => hauls.find((h) => h.slug === slug)?.title ?? slug;

const CLEAR = "__none";

export function HaulControl({ selected, shown, hauls }: { selected: string[]; shown: string[]; hauls: Haul[] }) {
  const router = useRouter();
  const [haul, setHaul] = useState("");
  const [onlyEmpty, setOnlyEmpty] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const clearing = haul === CLEAR;

  async function apply(ids: string[], label: string) {
    if (!haul) {
      setMsg("Pick a haul first.");
      return;
    }
    const name = clearing ? "" : haulTitle(hauls, haul);
    const ask = clearing
      ? `Take the haul off ${label}?`
      : `Set the haul "${name}" on ${label}${onlyEmpty ? " (only the ones with no haul yet)" : ", replacing any haul they have"}?`;
    if (!confirm(ask)) return;
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/admin/listings/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "haul", ids, haul: clearing ? null : haul, onlyEmpty: !clearing && onlyEmpty }),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(out.error ?? `HTTP ${res.status}`);
      setMsg(
        `${clearing ? "Cleared the haul on" : "Set the haul on"} ${out.changed}` +
          (out.same ? ` · ${out.same} already ${clearing ? "had none" : "in it"}` : "") +
          (out.hadHaul ? ` · ${out.hadHaul} already had a haul (kept)` : "") +
          (out.skipped ? ` · ${out.skipped} not changeable` : "") +
          (out.inNifty ? ` · ${out.inNifty} already in Nifty: fix the haul in Private Notes there too, or the hourly sync puts the old one back` : "") +
          (out.tiedByHand ? ` · ${out.tiedByHand} still tied by hand to another books haul (change it on the draft's page)` : "")
      );
      router.refresh();
    } catch (err) {
      setMsg((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const btn = "text-sm px-3 py-1.5 rounded border border-brand-ink/20 hover:border-brand-ink/50 disabled:opacity-40";
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span className="text-brand-ink/60">Haul</span>
      <select
        value={haul}
        onChange={(e) => setHaul(e.target.value)}
        aria-label="Haul"
        className="border border-brand-ink/20 rounded px-2 py-1 max-w-[20rem]"
      >
        <option value="">Pick a haul…</option>
        {hauls.map((h) => (
          <option key={h.slug} value={h.slug}>
            {h.title} ({h.date})
          </option>
        ))}
        <option value={CLEAR}>No haul (clear it)</option>
      </select>
      <label className="flex items-center gap-1 text-xs" title="Leave drafts that already have a haul alone">
        <input type="checkbox" checked={!clearing && onlyEmpty} disabled={clearing} onChange={(e) => setOnlyEmpty(e.target.checked)} /> only drafts with
        no haul
      </label>
      <button type="button" disabled={busy || !selected.length} onClick={() => apply(selected, `${selected.length} selected`)} className={btn}>
        Apply to selected ({selected.length})
      </button>
      <button type="button" disabled={busy || !shown.length} onClick={() => apply(shown, `all ${shown.length} shown`)} className={btn}>
        Apply to all shown ({shown.length})
      </button>
      {msg && <span className="text-brand-ink/70">{msg}</span>}
    </div>
  );
}
