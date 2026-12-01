"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { KIND_LABEL, PROBLEM_KINDS, type ProblemKind } from "@/lib/comms/problems-core";

async function post(body: Record<string, unknown>): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetch("/api/admin/inbox/problems", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    return { ok: res.ok && j.ok !== false, error: j.error };
  } catch {
    return { ok: false, error: "Network problem." };
  }
}

const btn = "text-xs px-2 py-1 rounded border border-brand-ink/20 hover:border-brand-ink/50 disabled:opacity-50";
const sel = "text-xs px-1.5 py-1 rounded border border-brand-ink/20 bg-white disabled:opacity-50";

/**
 * Say what went wrong, change what was guessed, or mark it "not a problem".
 * With `id` it edits the problem on file; without, it files one for the case.
 */
export function ProblemControls({ id, kind, dismissed, caseId, orderId }: { id: string | null; kind: ProblemKind | null; dismissed?: boolean; caseId?: string | null; orderId?: string | null }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function run(body: Record<string, unknown>) {
    setBusy(true);
    setErr(null);
    const r = await post(body);
    setBusy(false);
    if (!r.ok) setErr(r.error ?? "That didn't work.");
    else router.refresh();
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <select
        aria-label="What went wrong"
        className={sel}
        disabled={busy}
        value={dismissed ? "" : kind ?? ""}
        onChange={(e) => e.target.value && run(id ? { action: "mark", id, kind: e.target.value } : { action: "mark", caseId, orderId, kind: e.target.value })}
      >
        <option value="">{id ? (dismissed ? "Not a problem" : "Change…") : "Mark a problem…"}</option>
        {PROBLEM_KINDS.map((k) => (
          <option key={k} value={k}>{KIND_LABEL[k]}</option>
        ))}
      </select>
      {id && !dismissed && <button type="button" disabled={busy} className={btn} onClick={() => run({ action: "dismiss", id })}>Not a problem</button>}
      {err && <span className="text-xs text-red-700">{err}</span>}
    </span>
  );
}
