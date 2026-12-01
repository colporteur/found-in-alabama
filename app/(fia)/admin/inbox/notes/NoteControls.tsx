"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { NOTE_MAX, fillNote, noteProblem, type NoteMode, type NoteSettings } from "@/lib/comms/ship-note-core";

async function post(body: Record<string, unknown>): Promise<{ ok: boolean; error?: string; sent?: number; left?: number }> {
  try {
    const res = await fetch("/api/admin/inbox/ship-notes", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; sent?: number; left?: number };
    return { ...j, ok: res.ok && j.ok !== false };
  } catch {
    return { ok: false, error: "Network problem." };
  }
}

const btn = "text-xs px-2 py-1 rounded border border-brand-ink/20 hover:border-brand-ink/50 disabled:opacity-50";
const MODES: [NoteMode, string, string][] = [
  ["off", "Off", "No notes are prepared or sent."],
  ["review", "Prepare them for me", "Each new Standard Envelope order gets a note waiting on this page. Nothing goes out until you press Send."],
  ["auto", "Send automatically", "The note goes to the buyer as soon as the envelope's tracking number is on file, usually within ten minutes of eBay marking it shipped."],
];

/** The setting and the wording, with the note as a buyer would see it. */
export function NoteSettingsForm({ initial }: { initial: NoteSettings }) {
  const router = useRouter();
  const [mode, setMode] = useState<NoteMode>(initial.mode);
  const [text, setText] = useState(initial.text);
  const [days, setDays] = useState(String(initial.maxAgeDays));
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const preview = fillNote(text, { title: "1908 Postcard Birmingham Alabama Street Scene" });
  const problem = noteProblem(preview);
  async function save() {
    setBusy(true);
    setNote(null);
    const r = await post({ action: "settings", mode, text, maxAgeDays: Number(days) });
    setBusy(false);
    setNote(r.ok ? (mode === "off" ? "Saved. Notes are off." : "Saved. It applies to envelopes shipped from now on.") : r.error ?? "That didn't save.");
    if (r.ok) router.refresh();
  }
  return (
    <div className="space-y-4">
      <fieldset className="space-y-2 text-sm">
        {MODES.map(([value, label, help]) => (
          <label key={value} className="flex gap-2 items-start">
            <input type="radio" name="mode" className="mt-1" checked={mode === value} onChange={() => setMode(value)} />
            <span><span className="font-medium">{label}</span> <span className="text-brand-ink/60">— {help}</span></span>
          </label>
        ))}
      </fieldset>
      <label className="block text-sm">
        <span className="font-medium">The note</span> <span className="text-brand-ink/60">— {"{item}"} becomes the item&apos;s name.</span>
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={7} maxLength={NOTE_MAX} className="mt-1 w-full border border-brand-ink/20 rounded px-3 py-2 bg-white" />
      </label>
      <div className="text-sm">
        <div className="text-brand-ink/60 mb-1">As the buyer sees it</div>
        <div className="border border-brand-ink/15 rounded px-3 py-2 bg-white whitespace-pre-wrap break-words">{preview}</div>
        {problem && <p className="text-red-700 mt-1">{problem}</p>}
      </div>
      <label className="flex items-center gap-2 text-sm">
        <span className="flex-1">Skip a package shipped more than</span>
        <input type="number" min={1} max={7} value={days} onChange={(e) => setDays(e.target.value)} className="w-16 border border-brand-ink/20 rounded px-2 py-1 bg-white text-right" />
        <span className="w-16 text-brand-ink/60">days ago</span>
      </label>
      <div className="flex items-center gap-3">
        <button type="button" disabled={busy || (!!problem && mode !== "off")} onClick={save} className="px-4 py-2 rounded bg-brand-ink text-white text-sm disabled:opacity-50">{busy ? "Saving…" : "Save"}</button>
        {note && <span className="text-sm text-brand-ink/70">{note}</span>}
      </div>
    </div>
  );
}

/** Send every waiting note (ten at a time). */
export function SendAll({ count }: { count: number }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  async function go() {
    setBusy(true);
    setNote(null);
    const r = await post({ action: "send_all" });
    setBusy(false);
    setNote(r.ok ? `Sent ${r.sent ?? 0}.${r.left ? ` ${r.left} more waiting; press again.` : ""}` : `Sent ${r.sent ?? 0}, then stopped: ${r.error ?? "eBay refused one."}`);
    router.refresh();
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button type="button" disabled={busy} onClick={go} className="px-3 py-1.5 rounded bg-brand-ink text-white text-sm disabled:opacity-50">{busy ? "Sending…" : `Send ${count > 10 ? "the first 10" : count === 1 ? "it" : `all ${count}`}`}</button>
      {note && <span className="text-sm text-brand-ink/70">{note}</span>}
    </span>
  );
}

export function NoteButtons({ id, status }: { id: string; status: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function run(action: string) {
    setBusy(true);
    setErr(null);
    const r = await post({ action, id });
    setBusy(false);
    if (!r.ok) setErr(r.error ?? "That didn't work.");
    router.refresh();
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      {(status === "ready" || status === "failed") && <button type="button" disabled={busy} className={btn} onClick={() => run("send")}>{status === "failed" ? "Try again" : "Send"}</button>}
      {(status === "ready" || status === "failed") && <button type="button" disabled={busy} className={btn} onClick={() => run("skip")}>Skip</button>}
      {err && <span className="text-xs text-red-700">{err}</span>}
    </span>
  );
}
