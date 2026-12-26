"use client";

import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import type { SceneSettings } from "@/lib/scenes/settings";

export type SceneTile = { id: string; url: string; title: string; note: string; hidden: boolean; itemId: string };

async function post(body: unknown) {
  const res = await fetch("/api/admin/scenes", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
  if (!j.ok) throw new Error(j.error ?? "That didn't work");
  return j;
}

function Switch({ on, label, help, busy, onChange }: { on: boolean; label: string; help: string; busy: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex items-start gap-3 cursor-pointer">
      <input type="checkbox" role="switch" checked={on} disabled={busy} onChange={(e) => onChange(e.target.checked)} className="mt-1 h-5 w-5" />
      <span>
        <span className="font-medium">{label}</span> <span className="text-xs text-brand-ink/50">{on ? "On" : "Off"}</span>
        <span className="block text-sm text-brand-ink/60">{help}</span>
      </span>
    </label>
  );
}

export default function SceneControls({ initial, families, tiles, ready, children }: {
  initial: SceneSettings; families: Array<{ key: string; name: string }>; tiles: SceneTile[]; ready: boolean; children?: ReactNode;
}) {
  const router = useRouter();
  const [set, setSet] = useState(initial);
  const [hidden, setHidden] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const run = async (f: () => Promise<string>) => {
    setBusy(true); setMsg("");
    try { setMsg(await f()); } catch (e) { setMsg(e instanceof Error ? e.message : "That didn't work"); }
    setBusy(false);
  };
  const save = (next: SceneSettings, said: string) => run(async () => { setSet((await post({ settings: next })).settings); return said; });

  return (
    <div className="space-y-8">
      <div className="bg-white border border-brand-ink/15 rounded-lg p-5 space-y-5 max-w-2xl">
        <Switch on={set.show} busy={busy} label="Show scene photos to buyers"
          help="Turn this off and they are gone from all three sites at once. The photos are kept, so turning it back on brings them back."
          onChange={(v) => save({ ...set, show: v }, v ? "Buyers now see scene photos." : "Scene photos are off everywhere.")} />
        <Switch on={set.make} busy={busy} label="Make photos for new listings"
          help="Runs every 20 minutes. You can leave this on with the switch above off, to look them over first."
          onChange={(v) => save({ ...set, make: v }, v ? "Photos will be made every hour." : "No new photos will be made.")} />
        <fieldset className="space-y-1">
          <legend className="font-medium mb-1">Scenes in use</legend>
          {families.map((f) => (
            <label key={f.key} className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={!set.off.includes(f.key)} disabled={busy}
                onChange={(e) => save({ ...set, off: e.target.checked ? set.off.filter((k) => k !== f.key) : [...set.off, f.key] }, `${f.name}: ${e.target.checked ? "on" : "off"}.`)} />
              {f.name}
            </label>
          ))}
        </fieldset>
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" disabled={busy || !ready || !set.make} className="px-4 py-2 rounded-md bg-brand-ink text-white text-sm disabled:opacity-40"
            onClick={() => run(async () => {
              const { report: r } = await post({ build: true });
              router.refresh();
              return r.stopped ?? `Made ${r.made}, held ${r.held}, no scene for ${r.none}${r.errors ? `, ${r.errors} failed` : ""}. ${r.left} listings left to look at.`;
            })}>
            {busy ? "Working…" : "Make some now"}
          </button>
          <span role="status" className="text-sm">{msg}</span>
        </div>
      </div>

      {children}
      {tiles.length > 0 && (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {tiles.map((t) => {
            const off = hidden[t.id] ?? t.hidden;
            return (
              <figure key={t.id} className="bg-white border border-brand-ink/15 rounded-lg overflow-hidden">
                <a href={t.url} target="_blank" rel="noopener noreferrer" className="block bg-brand-paper">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={t.url} alt={t.title} loading="lazy" className={`w-full aspect-[4/3] object-contain ${off ? "opacity-30" : ""}`} />
                </a>
                <figcaption className="p-3 text-sm space-y-2">
                  <a href={`/item/${t.itemId}`} className="underline underline-offset-2">{t.title}</a>
                  <p className="text-xs text-brand-ink/60">{t.note}</p>
                  <button type="button" disabled={busy} className="text-xs px-3 py-1.5 rounded border border-brand-ink/25"
                    onClick={() => run(async () => { await post({ hide: t.id, hidden: !off }); setHidden((h) => ({ ...h, [t.id]: !off })); return off ? "Shown again." : "Hidden from buyers."; })}>
                    {off ? "Show again" : "Hide this one"}
                  </button>
                </figcaption>
              </figure>
            );
          })}
        </div>
      )}
    </div>
  );
}
