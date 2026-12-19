"use client";

// "Back to approved" for an "in Nifty" draft whose send never reached Nifty
// (the extension said it worked, but the item isn't in Nifty). FIA forgets
// the dead Nifty id and the extension sends the draft again. Two presses,
// no browser dialog. Refused if FIA has already seen the item in Nifty.

import { useState } from "react";
import { useRouter } from "next/navigation";

export function BackToApproved({ id }: { id: string }) {
  const router = useRouter();
  const [armed, setArmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function go() {
    if (!armed) {
      setArmed(true);
      setMsg(null);
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/listings/${id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "back_to_approved" }),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok || out.ok === false) throw new Error(out.error ?? `HTTP ${res.status}`);
      router.refresh();
    } catch (err) {
      setMsg((err as Error).message);
      setArmed(false);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="pt-2 mt-2 border-t border-brand-ink/10">
      <p className="text-xs text-brand-ink/60 mb-2">
        Not in Nifty after all? Check Nifty first (Listed, Drafts and publishing errors). This puts the draft back to Approved and
        forgets the Nifty id, so the extension sends it again.
      </p>
      <div className="flex flex-wrap gap-2 items-center">
        <button
          type="button"
          onClick={go}
          disabled={busy}
          className={`text-sm px-3 py-1.5 rounded border disabled:opacity-50 ${armed ? "bg-amber-700 text-white border-amber-700" : "border-brand-ink/30"}`}
        >
          {busy ? "Working…" : armed ? "Yes, it isn't in Nifty: back to approved" : "Back to approved"}
        </button>
        {armed && !busy && (
          <button type="button" onClick={() => setArmed(false)} className="text-sm underline text-brand-ink/60">
            cancel
          </button>
        )}
        {msg && <span className="text-sm text-red-800">{msg}</span>}
      </div>
    </div>
  );
}
