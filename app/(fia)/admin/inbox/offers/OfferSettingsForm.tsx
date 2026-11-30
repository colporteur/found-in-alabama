"use client";

// The offer rule's settings, with worked examples that follow the numbers
// as they are typed (same arithmetic as the server: lib/comms/offer-rule).

import { useState } from "react";
import { useRouter } from "next/navigation";
import { cleanOfferSettings, decideOffer, usd, type OfferSettings } from "@/lib/comms/offer-rule";

const EXAMPLES: { label: string; asking: number; original: number; days: number }[] = [
  { label: "$100 item, listed last week", asking: 100, original: 100, days: 7 },
  { label: "$100 item, listed 3 months ago", asking: 100, original: 100, days: 90 },
  { label: "$100 item on sale at $90, listed 3 months ago", asking: 90, original: 100, days: 90 },
  { label: "$100 item on sale at $70, listed 3 months ago", asking: 70, original: 100, days: 90 },
  { label: "$100 item on sale at $70, listed last week", asking: 70, original: 100, days: 7 },
];

export function OfferSettingsForm({ initial }: { initial: OfferSettings }) {
  const router = useRouter();
  const [s, setS] = useState<Record<keyof OfferSettings, string>>({ mode: initial.mode, nearAskingPct: String(initial.nearAskingPct), agedDays: String(initial.agedDays), agedOffOriginalPct: String(initial.agedOffOriginalPct), agedBelowSalePct: String(initial.agedBelowSalePct) });
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const clean = cleanOfferSettings(s);
  const now = new Date();
  const num = (k: keyof OfferSettings, label: string, suffix: string) => (
    <label className="flex items-center gap-2 text-sm">
      <span className="flex-1">{label}</span>
      <input type="number" min={0} step="any" inputMode="decimal" value={s[k]} onChange={(e) => setS({ ...s, [k]: e.target.value })} className="w-20 border border-brand-ink/20 rounded px-2 py-1 bg-white text-right" />
      <span className="w-10 text-brand-ink/60">{suffix}</span>
    </label>
  );
  async function save() {
    setBusy(true);
    setNote(null);
    try {
      const res = await fetch("/api/admin/inbox/offers", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(clean) });
      const j = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; settings?: OfferSettings };
      if (!res.ok || !j.ok || !j.settings) setNote(j.error ?? "That didn't save.");
      else {
        const v = j.settings;
        setS({ mode: v.mode, nearAskingPct: String(v.nearAskingPct), agedDays: String(v.agedDays), agedOffOriginalPct: String(v.agedOffOriginalPct), agedBelowSalePct: String(v.agedBelowSalePct) });
        setNote("Saved. It applies from the next check.");
        router.refresh();
      }
    } catch {
      setNote("Network problem — not saved.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-5">
      <fieldset className="space-y-2 text-sm">
        <legend className="font-medium mb-1">eBay offers</legend>
        {([["live", "Accept automatically", "Offers at or above the floor are accepted on eBay as soon as they are seen (checked every 10 minutes)."], ["watch", "Watch only", "Nothing is accepted. Each offer shows what the rule would have done; you answer it."], ["off", "Off", "Offers aren't looked at here."]] as const).map(([value, label, help]) => (
          <label key={value} className="flex gap-2 items-start">
            <input type="radio" name="mode" className="mt-1" checked={s.mode === value} onChange={() => setS({ ...s, mode: value })} />
            <span><span className="font-medium">{label}</span> <span className="text-brand-ink/60">— {help}</span></span>
          </label>
        ))}
      </fieldset>

      <div className="space-y-2 max-w-md">
        <p className="font-medium text-sm">The lowest offer accepted automatically</p>
        {num("nearAskingPct", "Any item: within this much of its asking price", "%")}
        {num("agedDays", "Deeper floor once an item has been listed more than", "days")}
        {num("agedOffOriginalPct", "…this much off the original price", "%")}
        {num("agedBelowSalePct", "…or, on sale, this much below the sale price (whichever is lower)", "%")}
      </div>

      <div>
        <p className="font-medium text-sm mb-1">What that means</p>
        <ul className="text-sm space-y-1">
          {EXAMPLES.map((ex) => {
            const d = decideOffer({ amount: 0.01, asking: ex.asking, original: ex.original, listedAt: new Date(now.getTime() - ex.days * 86400_000) }, clean, now);
            return <li key={ex.label} className="flex justify-between gap-4 border-b border-brand-ink/10 py-1"><span>{ex.label}</span><span className="font-medium whitespace-nowrap">{d.floor == null ? "—" : `${usd(d.floor)} or more`}</span></li>;
          })}
        </ul>
        <p className="text-xs text-brand-ink/60 mt-2">Offers for more than one of an item, or on a listing whose price can&apos;t be read, are always left for you. You can still accept anything lower by hand.</p>
      </div>

      <div className="flex items-center gap-3">
        <button type="button" disabled={busy} onClick={save} className="px-4 py-2 rounded bg-brand-ink text-white text-sm disabled:opacity-50">{busy ? "Saving…" : "Save"}</button>
        {note && <span className="text-sm text-brand-ink/70">{note}</span>}
      </div>
    </div>
  );
}
