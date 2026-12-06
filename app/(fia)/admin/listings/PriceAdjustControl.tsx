"use client";

// Bulk "adjust price by %": every chosen draft's current price moves by the
// percentage typed (negative lowers it), rounded to the nearest .87 by
// default. Only drafts that can still be edited change (uploading / ready /
// to review / sent back); approved ones and drafts with no price are skipped.

import { useState } from "react";
import { useRouter } from "next/navigation";
import { adjustPrice } from "@/lib/listings/price-adjust";

type PricedDraft = { id: string; price: number | null; title: string | null; titleHint?: string | null };

const money = (v: number) => `$${v.toFixed(2)}`;

export function PriceAdjustControl({ drafts, selected, shown }: { drafts: PricedDraft[]; selected: string[]; shown: string[] }) {
  const router = useRouter();
  const [pct, setPct] = useState("");
  const [round87, setRound87] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const byId = new Map(drafts.map((d) => [d.id, d]));

  const p = Number(pct.replace(/[%\s]/g, ""));
  const valid = pct.trim() !== "" && Number.isFinite(p) && p !== 0 && p > -100 && p <= 1000;

  async function apply(ids: string[], label: string) {
    if (!valid) {
      setMsg("Type a percentage first (e.g. 10 or -15).");
      return;
    }
    const plan = ids
      .map((id) => byId.get(id))
      .filter((d): d is PricedDraft => !!d && d.price != null && d.price > 0)
      .map((d) => ({ d, next: adjustPrice(d.price as number, p, round87) }))
      .filter((x) => x.next != null && Math.abs((x.next as number) - (x.d.price as number)) >= 0.005);
    if (!plan.length) {
      setMsg("Nothing would change (no prices, or the rounding lands on the same price).");
      return;
    }
    const sample = plan
      .slice(0, 6)
      .map((x) => `  ${money(x.d.price as number)} → ${money(x.next as number)}   ${(x.d.title ?? x.d.titleHint ?? "Untitled").slice(0, 40)}`)
      .join("\n");
    const more = plan.length > 6 ? `\n  …and ${plan.length - 6} more` : "";
    const verb = p > 0 ? `Raise` : `Lower`;
    if (
      !confirm(
        `${verb} ${label} by ${Math.abs(p)}%${round87 ? ", rounded to the nearest .87" : ""}?\n\n${plan.length} price${plan.length === 1 ? "" : "s"} will change:\n${sample}${more}`
      )
    )
      return;
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/admin/listings/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "price_pct", ids, pct: p, round87 }),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(out.error ?? `HTTP ${res.status}`);
      setMsg(
        `Changed ${out.changed}` +
          (out.unchanged ? ` · ${out.unchanged} unchanged after rounding` : "") +
          (out.noPrice ? ` · ${out.noPrice} with no price` : "") +
          (out.skipped ? ` · ${out.skipped} not editable (approved / in Nifty / writing)` : "")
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
      <span className="text-brand-ink/60">Adjust price by</span>
      <input
        value={pct}
        onChange={(e) => setPct(e.target.value)}
        inputMode="text"
        placeholder="±%"
        title="Positive raises, negative lowers (e.g. -15)"
        className="w-20 border border-brand-ink/20 rounded px-2 py-1"
      />
      <span className="text-brand-ink/60">%</span>
      <label className="flex items-center gap-1 text-xs">
        <input type="checkbox" checked={round87} onChange={(e) => setRound87(e.target.checked)} /> round to nearest .87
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
