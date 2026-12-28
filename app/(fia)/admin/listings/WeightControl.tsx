"use client";

// Shipping weight without opening the draft.
//   WeightControl — one weight on every chosen draft (cards and table view).
//   WeightCell    — the weight chip on a card: click it, type lb / oz.
//                   Enter saves; Tab saves and opens the next card's.
// The shipping choice is never changed here, only warned about.

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { DraftSummary } from "@/lib/listings/drafts";
import { ENVELOPE_MAX_OZ, readWeight, tooHeavyForEnvelope, weightBoxes, weightText } from "@/lib/listings/weight-input";

async function sendWeight(ids: string[], oz: number | null): Promise<{ changed: number; skipped: number }> {
  const res = await fetch("/api/admin/listings/bulk", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "weight", ids, oz }),
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(out.error ?? `HTTP ${res.status}`);
  return { changed: Number(out.changed ?? 0), skipped: Number(out.skipped ?? 0) };
}

const box = "border border-brand-ink/20 rounded px-2 py-1 w-14 text-right";

export function WeightControl({ drafts, selected, shown }: { drafts: DraftSummary[]; selected: string[]; shown: string[] }) {
  const router = useRouter();
  const [lb, setLb] = useState("");
  const [oz, setOz] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function apply(ids: string[], label: string) {
    const w = readWeight(lb, oz);
    if (!w.ok || w.oz == null) {
      setMsg(w.ok ? "Type a weight first." : w.error);
      return;
    }
    const want = new Set(ids);
    const heavy = drafts.filter((d) => want.has(d.id) && tooHeavyForEnvelope(d.shippingProfile, w.oz)).length;
    const warn = heavy
      ? `\n\n${heavy} of them ${heavy === 1 ? "is" : "are"} set to ship by Envelope, which stops at ${ENVELOPE_MAX_OZ} oz. The shipping choice won't change.`
      : "";
    if (!confirm(`Set the weight to ${weightText(w.oz)} on ${label}, replacing any weight they have?${warn}`)) return;
    setBusy(true);
    setMsg(null);
    try {
      const out = await sendWeight(ids, w.oz);
      setMsg(
        `Set ${weightText(w.oz)} on ${out.changed}` +
          (out.skipped ? ` · ${out.skipped} not changeable (in Nifty / published / writing)` : "") +
          (heavy ? ` · ${heavy} still set to Envelope` : "")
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
      <span className="text-brand-ink/60">Weight</span>
      <input value={lb} onChange={(e) => setLb(e.target.value)} inputMode="decimal" aria-label="Pounds" className={box} />
      <span className="text-brand-ink/60">lb</span>
      <input value={oz} onChange={(e) => setOz(e.target.value)} inputMode="decimal" aria-label="Ounces" className={box} />
      <span className="text-brand-ink/60">oz</span>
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

export function WeightCell({
  d,
  editable,
  open,
  onOpen,
  onClose,
  onNext,
}: {
  d: DraftSummary;
  editable: boolean;
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
  onNext: () => void;
}) {
  const router = useRouter();
  // What was just typed, shown until the page's own data catches up.
  const [typed, setTyped] = useState<number | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setTyped(undefined), [d.weightOz]);

  const given = typed !== undefined ? typed : d.weightOz || null;
  const oz = given ?? (d.assumedWeightOz || null);

  async function save(next: number | null) {
    setError(null);
    if (next === given) return;
    setTyped(next);
    try {
      const out = await sendWeight([d.id], next);
      if (out.skipped) throw new Error("Not saved: it has already gone to Nifty.");
      router.refresh();
    } catch (err) {
      setTyped(undefined);
      setError((err as Error).message);
    }
  }

  const chip = "rounded px-1.5 py-0.5 font-semibold";
  // Before it's written a missing weight is normal (the writer assumes one).
  const written = !!(d.title || d.shippingProfile);
  if (!oz && !written && !editable) return null;
  const cls = `${chip} ${oz || !written ? "bg-brand-ink/5 text-brand-ink" : "bg-red-100 text-red-900"}`;
  const label = oz ? `${weightText(oz)}${given ? "" : "*"}` : written ? "No weight" : "Add weight";
  const about = given ? "Weight given at intake or by hand" : oz ? "* assumed by the writer, not weighed" : "No weight yet";

  return (
    <>
      {open && editable ? (
        <WeightBoxes given={given} assumed={d.assumedWeightOz || null} onSave={save} onClose={onClose} onNext={onNext} />
      ) : editable ? (
        <button
          type="button"
          onClick={onOpen}
          title={`${about}. Click to change.`}
          className={`${cls} underline decoration-dotted underline-offset-2 hover:ring-1 hover:ring-brand-ink/40`}
        >
          {label}
        </button>
      ) : (
        <span className={cls} title={about}>
          {label}
        </span>
      )}
      {tooHeavyForEnvelope(d.shippingProfile, given) && (
        <span className="basis-full text-red-800">Over {ENVELOPE_MAX_OZ} oz: too heavy for Envelope</span>
      )}
      {error && <span className="basis-full text-red-800">{error}</span>}
    </>
  );
}

function WeightBoxes({
  given,
  assumed,
  onSave,
  onClose,
  onNext,
}: {
  given: number | null;
  assumed: number | null;
  onSave: (oz: number | null) => void;
  onClose: () => void;
  onNext: () => void;
}) {
  const [v, setV] = useState(() => weightBoxes(given));
  const [error, setError] = useState<string | null>(null);
  const hint = weightBoxes(assumed);

  /** True when what's typed is usable (and sent). */
  function commit(): boolean {
    const w = readWeight(v.lb, v.oz);
    if (!w.ok) {
      setError(w.error);
      return false;
    }
    onSave(w.oz);
    return true;
  }
  const keys = (e: React.KeyboardEvent<HTMLInputElement>, last: boolean) => {
    if (e.key === "Enter") {
      e.preventDefault();
      if (commit()) onClose();
    } else if (e.key === "Escape") {
      onClose();
    } else if (e.key === "Tab" && !e.shiftKey && last) {
      e.preventDefault();
      if (commit()) onNext();
    }
  };
  const small = "border border-brand-ink/30 rounded px-1 py-0.5 w-10 text-right bg-white";
  return (
    <span className="flex flex-wrap items-center gap-1">
      <input
        value={v.lb}
        onChange={(e) => setV({ ...v, lb: e.target.value })}
        onKeyDown={(e) => keys(e, false)}
        inputMode="decimal"
        aria-label="Pounds"
        placeholder={given ? "" : hint.lb}
        className={small}
      />
      lb
      <input
        value={v.oz}
        onChange={(e) => setV({ ...v, oz: e.target.value })}
        onKeyDown={(e) => keys(e, true)}
        onFocus={(e) => e.target.select()}
        autoFocus
        inputMode="decimal"
        aria-label="Ounces"
        placeholder={given ? "" : hint.oz}
        title="Enter saves. Tab saves and goes to the next item. Esc cancels."
        className={small}
      />
      oz
      <button type="button" onClick={() => commit() && onClose()} className="rounded bg-brand-ink text-white px-1.5 py-0.5">
        Save
      </button>
      <button type="button" onClick={onClose} aria-label="Cancel" className="px-1 text-brand-ink/60">
        ✕
      </button>
      {error && <span className="basis-full text-red-800">{error}</span>}
    </span>
  );
}
