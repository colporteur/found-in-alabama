"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { BuyRange } from "@/lib/buying/estimate-core";

/** The share of expected resale value Todd pays. Claude's estimates are held to it; it is never shown to sellers. */
export function BuyRangeForm({ initial }: { initial: BuyRange }) {
  const router = useRouter();
  const [min, setMin] = useState(String(initial.minPct));
  const [max, setMax] = useState(String(initial.maxPct));
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const dirty = min !== String(initial.minPct) || max !== String(initial.maxPct);

  async function save() {
    setBusy(true);
    setNote(null);
    try {
      const res = await fetch("/api/admin/inbox/buying", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "range", minPct: min, maxPct: max }) });
      const j = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; range?: BuyRange };
      if (!res.ok || !j.ok || !j.range) {
        setNote(j.error ?? "That didn't save.");
        return;
      }
      setMin(String(j.range.minPct));
      setMax(String(j.range.maxPct));
      setNote("Saved. It applies to estimates made from now on.");
      router.refresh();
    } catch {
      setNote("Network problem; nothing changed.");
    } finally {
      setBusy(false);
    }
  }

  const input = "w-16 border border-brand-ink/20 rounded px-2 py-1 text-sm bg-white";
  return (
    <div className="border border-brand-ink/15 rounded bg-white p-3 text-sm space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor="range-min">Between</label>
        <input id="range-min" inputMode="decimal" value={min} onChange={(e) => setMin(e.target.value)} className={input} />
        <label htmlFor="range-max">% and</label>
        <input id="range-max" inputMode="decimal" value={max} onChange={(e) => setMax(e.target.value)} className={input} />
        <span>% of expected resale value.</span>
        <button type="button" disabled={busy || !dirty} onClick={save} className="px-3 py-1 rounded border border-brand-ink/20 hover:border-brand-ink/50 disabled:opacity-50">
          {busy ? "Saving…" : "Save"}
        </button>
        {note && <span className="text-brand-ink/60">{note}</span>}
      </div>
      <p className="text-brand-ink/60">
        Claude&apos;s estimates lean toward the low end for big lots and slow material, toward the high end for strong pieces you&apos;d list singly, and can&apos;t recommend more than the top of the range, postage included. Sellers never see this.
      </p>
    </div>
  );
}
