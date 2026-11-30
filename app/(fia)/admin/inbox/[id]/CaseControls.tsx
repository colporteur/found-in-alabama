"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

export function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        navigator.clipboard?.writeText(text).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        });
      }}
      className="text-xs px-2 py-1 rounded border border-brand-ink/20 hover:border-brand-ink/50"
    >
      {done ? "Copied" : label}
    </button>
  );
}

export function SyncNow() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  return (
    <span className="flex items-center gap-2 text-sm">
      {note && <span className="text-brand-ink/60 max-w-md break-words">{note}</span>}
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setNote(null);
          try {
            const res = await fetch("/api/cron/comms-sync");
            const j = (await res.json()) as { messagesAdded?: number; errors?: string[]; error?: string };
            setNote(j.error ?? (j.errors?.length ? j.errors[0] : `${j.messagesAdded ?? 0} new`));
            router.refresh();
          } catch {
            setNote("Sync failed");
          } finally {
            setBusy(false);
          }
        }}
        className="px-3 py-1.5 rounded border border-brand-ink/20 hover:border-brand-ink/50 disabled:opacity-50"
      >
        {busy ? "Checking…" : "Check now"}
      </button>
    </span>
  );
}

function useQuickDraft(id: string, setText: (t: string) => void) {
  const [drafting, setDrafting] = useState(false);
  const [draftError, setDraftError] = useState<string | null>(null);
  async function draft() {
    setDrafting(true);
    setDraftError(null);
    try {
      const res = await fetch(`/api/admin/inbox/${id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "quick_draft" }) });
      const j = (await res.json().catch(() => ({}))) as { ok?: boolean; text?: string; error?: string };
      if (j.ok && j.text) setText(j.text);
      else setDraftError(j.error ?? "Couldn't write a draft.");
    } catch {
      setDraftError("Network problem — no draft written.");
    } finally {
      setDrafting(false);
    }
  }
  return { drafting, draftError, draft };
}

function DraftNote({ by }: { by: string | null }) {
  if (!by) return null;
  return <p className="text-xs text-brand-earth mb-1">Draft by {by.replace(/\s*\(.*\)$/, "")} — review before sending.</p>;
}

export function CaseControls({ id, state, canReply, max, draft = "", draftBy = null }: { id: string; state: string; canReply: boolean; max: number; draft?: string; draftBy?: string | null }) {
  const router = useRouter();
  const [text, setText] = useState(draft);
  const q = useQuickDraft(id, setText);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState(false);

  async function act(action: string, payload: Record<string, unknown> = {}) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/inbox/${id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, ...payload }),
      });
      const j = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || j.ok === false) {
        setError(j.error ?? "That didn't work.");
        return false;
      }
      start(() => router.refresh());
      return true;
    } catch {
      setError("Network problem — nothing was sent.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  const working = busy || pending;
  return (
    <div className="space-y-3">
      {canReply && (
        <div>
          <DraftNote by={text === draft && draft ? draftBy : null} />
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={6}
            maxLength={max}
            placeholder="Write a reply…"
            className="w-full border border-brand-ink/20 rounded p-2 text-sm"
          />
          <div className="flex items-center justify-between gap-2 mt-1">
            <span className="flex items-center gap-2 text-xs text-brand-ink/50">
              {text.length}/{max}
              <button type="button" disabled={q.drafting} onClick={q.draft} className="px-2 py-1 rounded border border-brand-ink/20 hover:border-brand-ink/50 text-brand-ink disabled:opacity-50">
                {q.drafting ? "Writing…" : "Quick draft"}
              </button>
              {q.draftError && <span className="text-red-700">{q.draftError}</span>}
            </span>
            <button
              type="button"
              disabled={working || !text.trim()}
              onClick={async () => {
                if (await act("reply", { text })) setText("");
              }}
              className="px-4 py-2 rounded bg-brand-ink text-white text-sm disabled:opacity-40"
            >
              {working ? "Sending…" : "Send on eBay"}
            </button>
          </div>
        </div>
      )}
      {error && <p className="text-sm text-red-700">{error}</p>}
      <div className="flex flex-wrap gap-2 text-sm">
        {state !== "resolved" && (
          <button type="button" disabled={working} onClick={() => act("resolve")} className="px-3 py-1.5 rounded border border-brand-ink/20 hover:border-brand-ink/50">
            Mark resolved
          </button>
        )}
        {state === "needs_reply" && (
          <button type="button" disabled={working} onClick={() => act("waiting")} className="px-3 py-1.5 rounded border border-brand-ink/20 hover:border-brand-ink/50">
            Handled elsewhere
          </button>
        )}
        {state !== "needs_reply" && (
          <button type="button" disabled={working} onClick={() => act("reopen")} className="px-3 py-1.5 rounded border border-brand-ink/20 hover:border-brand-ink/50">
            Move to Needs reply
          </button>
        )}
      </div>
    </div>
  );
}

/** Two presses on purpose: the first arms it, the second does it. */
export function ResolveOlder({ days = 7 }: { days?: number }) {
  const router = useRouter();
  const [armed, setArmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  return (
    <span className="flex flex-wrap items-center gap-2 text-sm">
      {note && <span className="text-brand-ink/60">{note}</span>}
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          if (!armed) {
            setArmed(true);
            setTimeout(() => setArmed(false), 5000);
            return;
          }
          setBusy(true);
          try {
            const res = await fetch("/api/admin/inbox", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ action: "resolve_older", days }),
            });
            const j = (await res.json()) as { signOffs?: number; aged?: number; error?: string };
            setNote(j.error ?? `${(j.signOffs ?? 0) + (j.aged ?? 0)} moved to Resolved`);
            router.refresh();
          } catch {
            setNote("That didn't work.");
          } finally {
            setBusy(false);
            setArmed(false);
          }
        }}
        className={`px-3 py-1.5 rounded border ${armed ? "border-red-700 text-red-700" : "border-brand-ink/20 hover:border-brand-ink/50"} disabled:opacity-50`}
      >
        {busy ? "Working…" : armed ? "Press again to confirm" : `Resolve sign-offs and anything older than ${days} days`}
      </button>
    </span>
  );
}

/** For venues with no API: write the reply here, then copy it and jump to the venue. */
export function CopyAndOpen({ id, url, venue, draft = "", draftBy = null }: { id: string; url: string | null; venue: string; draft?: string; draftBy?: string | null }) {
  const [text, setText] = useState(draft);
  const q = useQuickDraft(id, setText);
  const [done, setDone] = useState(false);
  return (
    <div>
      <DraftNote by={text === draft && draft ? draftBy : null} />
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={5} placeholder={`Write a reply to paste into ${venue}…`} className="w-full border border-brand-ink/20 rounded p-2 text-sm" />
      <div className="flex flex-wrap items-center justify-end gap-2 mt-1">
        <button type="button" disabled={q.drafting} onClick={q.draft} className="text-xs px-2 py-1 rounded border border-brand-ink/20 hover:border-brand-ink/50 disabled:opacity-50">
          {q.drafting ? "Writing…" : "Quick draft"}
        </button>
        {q.draftError && <span className="text-xs text-red-700">{q.draftError}</span>}
        {done && <span className="text-xs text-brand-ink/60">Copied — paste it in {venue}, then press Handled elsewhere.</span>}
        <button
          type="button"
          onClick={() => {
            const go = () => {
              setDone(true);
              if (url) window.open(url, "_blank", "noopener");
            };
            if (text.trim() && navigator.clipboard) navigator.clipboard.writeText(text.trim()).then(go, go);
            else go();
          }}
          className="px-4 py-2 rounded bg-brand-ink text-white text-sm"
        >
          {text.trim() ? `Copy and open ${venue}` : `Open ${venue}`}
        </button>
      </div>
    </div>
  );
}
