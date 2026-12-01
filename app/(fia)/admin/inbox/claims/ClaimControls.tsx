"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

async function post(body: Record<string, unknown>): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetch("/api/admin/inbox/claims", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    return { ok: res.ok && j.ok !== false, error: j.error };
  } catch {
    return { ok: false, error: "Network problem." };
  }
}

const btn = "text-xs px-2 py-1 rounded border border-brand-ink/20 hover:border-brand-ink/50 disabled:opacity-50";

/** On an order card: start tracking a claim for this package. */
export function StartClaim({ orderId, caseId }: { orderId: string; caseId: string | null }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function go(reason: "lost" | "damaged") {
    setBusy(true);
    setErr(null);
    const r = await post({ action: "open", orderId, caseId, reason });
    setBusy(false);
    if (!r.ok) setErr(r.error ?? "That didn't work.");
    else router.push("/admin/inbox/claims");
  }
  return (
    <span className="flex flex-wrap items-center gap-2">
      <span className="text-brand-ink/60">Shipping claim:</span>
      <button type="button" disabled={busy} onClick={() => go("lost")} className={btn}>Never arrived</button>
      <button type="button" disabled={busy} onClick={() => go("damaged")} className={btn}>Arrived damaged</button>
      {err && <span className="text-red-700">{err}</span>}
    </span>
  );
}

export function CopyLine({ label, value }: { label: string; value: string | null }) {
  const [done, setDone] = useState(false);
  if (!value) return null;
  return (
    <div className="flex items-baseline gap-2">
      <span className="w-28 shrink-0 text-brand-ink/60">{label}</span>
      <span className="break-all">{value}</span>
      <button type="button" className="text-xs underline text-brand-ink/60" onClick={() => navigator.clipboard?.writeText(value).then(() => (setDone(true), setTimeout(() => setDone(false), 1500)))}>{done ? "copied" : "copy"}</button>
    </div>
  );
}

/** On the claims page: move a claim along and keep its reference and payout. */
export function ClaimStatusControls({ id, status, claimRef, paidAmount, note, canFile }: { id: string; status: string; claimRef: string | null; paidAmount: number | null; note: string | null; canFile: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [ref, setRef] = useState(claimRef ?? "");
  const [paid, setPaid] = useState(paidAmount == null ? "" : String(paidAmount));
  const [text, setText] = useState(note ?? "");
  async function save(patch: Record<string, unknown>) {
    setBusy(true);
    setErr(null);
    const r = await post({ action: "update", id, ...patch });
    setBusy(false);
    if (!r.ok) setErr(r.error ?? "That didn't save.");
    else router.refresh();
  }
  const field = "border border-brand-ink/20 rounded px-2 py-1 bg-white text-sm";
  return (
    <div className="mt-3 space-y-2 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        {status === "waiting" && <button type="button" disabled={busy} onClick={() => save({ status: "filed", claimRef: ref })} className={`${btn} ${canFile ? "bg-brand-ink text-white border-brand-ink" : ""}`}>I filed it</button>}
        {status === "filed" && (
          <>
            <button type="button" disabled={busy} onClick={() => save({ status: "paid", paidAmount: paid === "" ? null : paid, claimRef: ref })} className={`${btn} bg-brand-ink text-white border-brand-ink`}>It was paid</button>
            <button type="button" disabled={busy} onClick={() => save({ status: "denied", claimRef: ref })} className={btn}>It was denied</button>
            <button type="button" disabled={busy} onClick={() => save({ status: "waiting" })} className={btn}>Not filed after all</button>
          </>
        )}
        {(status === "waiting" || status === "filed") && <button type="button" disabled={busy} onClick={() => save({ status: "dropped" })} className={btn}>Drop it</button>}
        {(status === "dropped" || status === "denied" || status === "paid") && <button type="button" disabled={busy} onClick={() => save({ status: status === "dropped" ? "waiting" : "filed" })} className={btn}>Reopen</button>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <input value={ref} onChange={(e) => setRef(e.target.value)} placeholder="Claim number" className={`${field} w-40`} />
        {(status === "filed" || status === "paid") && <input value={paid} onChange={(e) => setPaid(e.target.value)} placeholder="Paid $" inputMode="decimal" className={`${field} w-24`} />}
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Note" className={`${field} flex-1 min-w-[10rem]`} />
        <button type="button" disabled={busy} onClick={() => save({ claimRef: ref, note: text, ...(paid !== "" ? { paidAmount: paid } : {}) })} className={btn}>Save</button>
      </div>
      {err && <p className="text-xs text-red-700">{err}</p>}
    </div>
  );
}
