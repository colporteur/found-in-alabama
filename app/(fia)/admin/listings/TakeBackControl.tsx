"use client";

// Sent to Claude by mistake (Dec 30, 2026): take the picked drafts out of
// Claude's queue in one go. They go back to Ready (or Review if written).

import { useState } from "react";
import { useRouter } from "next/navigation";

type D = { id: string; status: string };

export function TakeBackControl({ drafts, picked, onDone }: { drafts: D[]; picked: Set<string>; onDone?: () => void }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const ids = drafts.filter((d) => picked.has(d.id) && d.status === "with_claude").map((d) => d.id);

  async function go() {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/admin/listings/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "take_back", ids }),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(out.error ?? `HTTP ${res.status}`);
      setMsg(`Took ${out.changed} back from Claude.` + (out.skipped ? ` ${out.skipped} had already moved on.` : ""));
      onDone?.();
      router.refresh();
    } catch (err) {
      setMsg((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!ids.length && !msg) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      {ids.length > 0 && (
        <button
          type="button"
          disabled={busy}
          onClick={go}
          className="text-sm px-3 py-1.5 rounded font-medium border border-brand-ink/20 disabled:opacity-40"
          title="Out of Claude's queue, back to Ready to write (or To review if already written)"
        >
          Take back from Claude ({ids.length})
        </button>
      )}
      {msg && <span className="text-brand-ink/70">{msg}</span>}
    </div>
  );
}
