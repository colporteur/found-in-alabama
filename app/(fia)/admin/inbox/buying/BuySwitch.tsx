"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { BuySettings, BuySite } from "@/lib/buying/core";

const SITES: [BuySite, string, string][] = [
  ["fia", "Found in Alabama", "foundinalabama.com/we-buy"],
  ["tes", "The Ephemeral State", "theephemeralstate.com/we-buy"],
  ["rnr", "Revelry & Reverence", "revelryandreverence.com/we-buy"],
];

/** Opens or closes each shop's We buy form. Closed shows "not buying at the moment". */
export function BuySwitch({ initial }: { initial: BuySettings }) {
  const router = useRouter();
  const [value, setValue] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  async function set(site: BuySite, on: boolean) {
    const next = { ...value, [site]: { on } };
    setValue(next);
    setBusy(true);
    setNote(null);
    try {
      const res = await fetch("/api/admin/inbox/buying", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(next) });
      const j = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !j.ok) {
        setValue(value);
        setNote(j.error ?? "That didn't save.");
      } else {
        setNote("Saved.");
        router.refresh();
      }
    } catch {
      setValue(value);
      setNote("Network problem; nothing changed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="border border-brand-ink/15 rounded bg-white divide-y divide-brand-ink/10">
      {SITES.map(([site, name, where]) => (
        <label key={site} className="flex items-center justify-between gap-4 p-3 cursor-pointer">
          <span>
            <span className="font-medium">{name}</span>
            <span className="block text-sm text-brand-ink/60">{value[site].on ? `Buying: the form is open on ${where}` : `Not buying: ${where} says to check back later`}</span>
          </span>
          <input type="checkbox" checked={value[site].on} disabled={busy} onChange={(e) => set(site, e.target.checked)} className="h-5 w-5" aria-label={`Buying on ${name}`} />
        </label>
      ))}
      {note && <p className="p-3 text-sm text-brand-ink/60">{note}</p>}
    </div>
  );
}
