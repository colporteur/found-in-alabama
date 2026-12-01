"use client";

// Reply box for a We buy submission (WE-BUY-1): emails the seller from the
// shop's buying@ address and keeps the reply on the thread. Sent only when
// Todd presses the button.

import { useState } from "react";
import { useRouter } from "next/navigation";

export function BuyReply({ id, to, from, draft = "", draftBy = null }: { id: string; to: string; from: string; draft?: string; draftBy?: string | null }) {
  const router = useRouter();
  const [text, setText] = useState(draft);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  async function send() {
    setBusy(true);
    setNote(null);
    try {
      const res = await fetch(`/api/admin/inbox/${id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "buy_reply", text }) });
      const j = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !j.ok) {
        setNote({ ok: false, text: j.error ?? "That didn't send." });
        return;
      }
      setText("");
      setNote({ ok: true, text: `Emailed to ${to}.` });
      router.refresh();
    } catch {
      setNote({ ok: false, text: "Network problem. Check the thread before trying again, in case it did go out." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      {text === draft && draft && draftBy && <p className="text-xs text-brand-ink/60 mb-1">Draft by {draftBy}. Nothing has been sent.</p>}
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={6} maxLength={6000} placeholder="Write to the seller: an offer, a question, or a polite pass…" className="w-full border border-brand-ink/20 rounded p-2 text-sm" />
      <div className="flex flex-wrap items-center justify-between gap-2 mt-1">
        <span className="text-xs text-brand-ink/60">Goes by email to {to}, from {from}. Their reply comes back to this thread.</span>
        <span className="flex items-center gap-2">
          {note && <span className={`text-xs ${note.ok ? "text-brand-ink/60" : "text-red-700"}`}>{note.text}</span>}
          <button type="button" disabled={busy || text.trim().length < 2} onClick={send} className="px-3 py-1.5 rounded bg-brand-ink text-white text-sm disabled:opacity-50">
            {busy ? "Sending…" : "Send email"}
          </button>
        </span>
      </div>
    </div>
  );
}
