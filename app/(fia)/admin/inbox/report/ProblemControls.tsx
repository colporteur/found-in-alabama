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

/**
 * Refund hand-off (COMMS-6f): opens the order on the marketplace, where the
 * refund itself is sent, and records the amount here for the problem report.
 * Nothing is refunded from this page.
 */
export function RefundBox({ orderId, caseId, orderUrl, venue, total, recorded }: { orderId: string; caseId: string; orderUrl: string | null; venue: string; total: string | null; recorded: { refunded: number; kind: ProblemKind } | null }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState(recorded ? recorded.refunded.toFixed(2) : total ?? "");
  const [kind, setKind] = useState<string>(recorded && recorded.kind !== "refund" ? recorded.kind : "");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  async function save() {
    setBusy(true);
    setNote(null);
    const r = await post({ action: "refund", orderId, caseId, amount: Number(amount), kind: kind || null });
    setBusy(false);
    if (!r.ok) setNote(r.error ?? "That didn't save.");
    else {
      setOpen(false);
      router.refresh();
    }
  }
  if (!open) {
    return (
      <span className="inline-flex flex-wrap items-center gap-2">
        {recorded && <span>Refund of ${recorded.refunded.toFixed(2)} on file.</span>}
        <button type="button" className={btn} onClick={() => setOpen(true)}>{recorded ? "Change" : "Refund…"}</button>
      </span>
    );
  }
  return (
    <div className="border border-brand-ink/15 rounded p-2 space-y-2 bg-white">
      <p>
        1. Send the refund on {venue}.{" "}
        {orderUrl ? <a href={orderUrl} target="_blank" rel="noreferrer" className="underline font-medium">Open the order on {venue}</a> : `Open the order in ${venue}.`}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <span>2. Then note it here: $</span>
        <input type="number" min={0} step="0.01" inputMode="decimal" aria-label="Amount refunded" value={amount} onChange={(e) => setAmount(e.target.value)} className="w-24 border border-brand-ink/20 rounded px-2 py-1 bg-white text-right" />
        <select aria-label="What went wrong" className={sel} value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="">Reason (optional)</option>
          {PROBLEM_KINDS.filter((k) => k !== "refund").map((k) => (
            <option key={k} value={k}>{KIND_LABEL[k]}</option>
          ))}
        </select>
        <button type="button" disabled={busy || !(Number(amount) > 0)} className={btn} onClick={save}>{busy ? "Saving…" : "Save"}</button>
        <button type="button" disabled={busy} className={btn} onClick={() => setOpen(false)}>Cancel</button>
      </div>
      <p className="text-brand-ink/60">Nothing is refunded from this page; it only keeps the record.</p>
      {note && <p className="text-red-700">{note}</p>}
    </div>
  );
}

