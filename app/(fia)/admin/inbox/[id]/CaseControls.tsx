"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { checkCounter, COUNTER_NOTE_MAX } from "@/lib/comms/ebay-offers-core";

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
        {state !== "resolved" && (
          // Same as Mark resolved, then straight back to what still needs a reply.
          <button
            type="button"
            disabled={working}
            onClick={async () => {
              if (await act("resolve")) router.push("/admin/inbox?tab=needs_reply");
            }}
            className="px-3 py-1.5 rounded border border-brand-ink bg-brand-ink text-white hover:opacity-90 disabled:opacity-40"
          >
            Mark resolved and return to inbox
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
export function CopyAndOpen({ id, url, venue, draft = "", draftBy = null, deskLimit = 0 }: { id: string; url: string | null; venue: string; draft?: string; draftBy?: string | null; /** >0 when the desk extension can carry a reply to this venue */ deskLimit?: number }) {
  const router = useRouter();
  const [text, setText] = useState(draft);
  const q = useQuickDraft(id, setText);
  const [done, setDone] = useState(false);
  const [queueing, setQueueing] = useState(false);
  const [queueNote, setQueueNote] = useState<string | null>(null);
  const [atDesk, setAtDesk] = useState(false);
  useEffect(() => {
    // The extension marks the page when it is installed in this browser.
    const check = () => setAtDesk(!!document.documentElement.dataset.fiaExt);
    check();
    const t = setTimeout(check, 1500);
    return () => clearTimeout(t);
  }, []);
  async function approve() {
    setQueueing(true);
    setQueueNote(null);
    try {
      const res = await fetch(`/api/admin/inbox/${id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "queue_reply", text }) });
      const j = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !j.ok) {
        setQueueNote(j.error ?? "That didn't work; nothing was queued.");
        return;
      }
      // At the desk the extension starts on it straight away.
      if (atDesk) window.postMessage({ source: "fia-inbox", type: "run" }, window.location.origin);
      setQueueNote(atDesk ? "Approved — the extension is opening it now." : "Approved. It will be waiting at your desk.");
      router.refresh();
    } catch {
      setQueueNote("Network problem — nothing was queued.");
    } finally {
      setQueueing(false);
    }
  }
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
              // A mail link opens the mail app; a blank tab would only be left behind.
              if (url?.startsWith("mailto:")) window.location.href = url;
              else if (url) window.open(url, "_blank", "noopener");
            };
            if (text.trim() && navigator.clipboard) navigator.clipboard.writeText(text.trim()).then(go, go);
            else go();
          }}
          className="px-4 py-2 rounded bg-brand-ink text-white text-sm"
        >
          {text.trim() ? `Copy and open ${venue}` : `Open ${venue}`}
        </button>
        {deskLimit > 0 && (
          <button type="button" disabled={queueing || !text.trim() || text.trim().length > deskLimit} onClick={approve} className="px-4 py-2 rounded border border-brand-ink text-sm disabled:opacity-40">
            {queueing ? "Approving…" : atDesk ? "Approve and send from here" : "Approve — send from my desk"}
          </button>
        )}
      </div>
      {deskLimit > 0 && text.trim().length > deskLimit && <p className="text-xs text-red-700 mt-1 text-right">{text.trim().length}/{deskLimit} characters — too long for {venue}.</p>}
      {queueNote && <p className="text-xs text-brand-ink/70 mt-1 text-right">{queueNote}</p>}
    </div>
  );
}

export type DeskAction = { id: string; status: string; body: string; note: string | null; approvedAt: string; startedAt: string | null; finishedAt: string | null };

const ago = (iso: string | null) => {
  if (!iso) return "";
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
};

/** Where an approved reply stands, with the choices that fit. */
export function DeskStatus({ caseId, venue, action, deskSeenAt }: { caseId: string; venue: string; action: DeskAction | null; deskSeenAt: string | null }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  // Asked once more shortly after: a send takes a few seconds.
  useEffect(() => {
    if (!action || (action.status !== "queued" && action.status !== "sending")) return;
    const t = setInterval(() => router.refresh(), 8000);
    return () => clearInterval(t);
  }, [action, router]);
  if (!action || action.status === "cancelled") return null;
  async function act(name: string) {
    setBusy(true);
    setErr(null);
    try {
      const res = await fetch(`/api/admin/inbox/${caseId}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: name, actionId: action!.id }) });
      const j = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !j.ok) setErr(j.error ?? "That didn't work.");
      else if (name === "requeue_action" && document.documentElement.dataset.fiaExt) window.postMessage({ source: "fia-inbox", type: "run" }, window.location.origin);
      router.refresh();
    } catch {
      setErr("Network problem.");
    } finally {
      setBusy(false);
    }
  }
  const btn = "text-xs px-2 py-1 rounded border border-brand-ink/20 hover:border-brand-ink/50 disabled:opacity-50";
  const stuck = action.status === "sending" && !!action.startedAt && Date.now() - new Date(action.startedAt).getTime() > 4 * 60000;
  const deskOn = !!deskSeenAt && Date.now() - new Date(deskSeenAt).getTime() < 5 * 60000;
  return (
    <div className={`border rounded p-3 text-sm ${action.status === "failed" || stuck ? "border-red-700/50 bg-red-50" : "border-brand-ink/15 bg-white"}`}>
      {action.status === "queued" && (
        <p>
          <span className="font-medium">Approved {ago(action.approvedAt)}</span> — waiting for your desk.{" "}
          <span className="text-brand-ink/60">{deskOn ? "The extension is on; it sends from its Inbox panel or when you press Send." : deskSeenAt ? `The extension last checked in ${ago(deskSeenAt)}.` : "The extension hasn't checked in yet."}</span>
        </p>
      )}
      {action.status === "sending" && !stuck && <p className="font-medium">Sending from your desk now…</p>}
      {stuck && <p><span className="font-medium">Not confirmed.</span> The extension started this {ago(action.startedAt)} and never saw the reply appear. Look at the conversation on {venue} before choosing.</p>}
      {action.status === "failed" && <p><span className="font-medium">Didn&apos;t send.</span></p>}
      {action.status === "sent" && <p className="text-brand-ink/70">Sent from your desk {ago(action.finishedAt)}.</p>}
      {action.note && action.status !== "sent" && <p className="text-xs text-brand-ink/70 mt-1">{action.note}</p>}
      {action.status !== "sent" && <p className="mt-2 whitespace-pre-wrap break-words text-brand-ink/80 border-l-2 border-brand-ink/20 pl-2">{action.body}</p>}
      {err && <p className="text-xs text-red-700 mt-1">{err}</p>}
      <div className="flex flex-wrap gap-2 mt-2">
        {(stuck || action.status === "failed") && <button type="button" disabled={busy} onClick={() => act("requeue_action")} className={btn}>Try again</button>}
        {(stuck || action.status === "failed") && <button type="button" disabled={busy} onClick={() => act("mark_sent")} className={btn}>It did go out</button>}
        {(action.status === "queued" || stuck || action.status === "failed") && <button type="button" disabled={busy} onClick={() => act("cancel_action")} className={btn}>Cancel</button>}
      </div>
    </div>
  );
}


export type OfferView = { id: string; quantity: number; amount: string; asking: string | null; original: string | null; floor: string | null; verdict: string; reason: string | null; status: string; error: string | null; expiresAt: string | null; actedBy: string | null };

/**
 * An offer and what the rule made of it. eBay Best Offers get Todd's own
 * Accept / Counter / Decline and a link to the offer on eBay; with `answerOn` (Whatnot, Mercari) the offer is answered
 * on that marketplace's own page and this only links there.
 */
export function OfferPanel({ caseId, offer, answerOn = null, ebayUrl = null }: { caseId: string; offer: OfferView; ebayUrl?: string | null; answerOn?: { name: string; url: string | null } | null }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<"offer_accept" | "offer_decline" | "offer_counter" | null>(null);
  const [price, setPrice] = useState("");
  const [note, setNote] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const money = (v: string | null) => (v == null ? "—" : `$${Number(v).toFixed(2)}`);
  const stillOpen = offer.status === "open" || offer.status === "failed";
  const open = stillOpen && !answerOn;
  async function act(action: "offer_accept" | "offer_decline" | "offer_counter") {
    setBusy(true);
    setErr(null);
    try {
      const res = await fetch(`/api/admin/inbox/${caseId}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, offerId: offer.id, ...(action === "offer_counter" ? { price, note } : {}) }) });
      const j = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !j.ok) setErr(j.error ?? "That didn't work.");
      // A refused counter keeps its form, so the price and note aren't lost.
      if ((res.ok && j.ok) || action !== "offer_counter") setConfirm(null);
      router.refresh();
    } catch {
      setErr("Network problem — check eBay before trying again.");
    } finally {
      setBusy(false);
    }
  }
  const btn = "px-3 py-1.5 rounded border text-sm disabled:opacity-50";
  const counter = checkCounter(price, { amount: Number(offer.amount), asking: offer.asking == null ? null : Number(offer.asking), quantity: offer.quantity });
  const ebayLink = ebayUrl && <a href={ebayUrl} target="_blank" rel="noreferrer" className={`${btn} border-brand-ink/30 inline-block`}>Open offer on eBay</a>;
  return (
    <div className={`border rounded p-3 text-sm ${offer.status === "failed" ? "border-red-700/50 bg-red-50" : "border-brand-ink/15 bg-white"}`}>
      <div className="flex flex-wrap gap-x-6 gap-y-1">
        <span>Offer <span className="font-medium">{money(offer.amount)}</span></span>
        <span>Asking <span className="font-medium">{money(offer.asking)}</span>{offer.original && offer.asking && Number(offer.original) > Number(offer.asking) ? <span className="text-brand-ink/60"> (was {money(offer.original)})</span> : null}</span>
        <span>Your automatic floor <span className="font-medium">{money(offer.floor)}</span></span>
      </div>
      {offer.reason && <p className="text-brand-ink/70 mt-1">{offer.reason}</p>}
      {offer.status === "accepted" && <p className="mt-1 text-green-800">Accepted{offer.actedBy ? ` by ${offer.actedBy}` : ""}.</p>}
      {offer.status === "declined" && <p className="mt-1">Declined{offer.actedBy ? ` by ${offer.actedBy}` : ""}.</p>}
      {offer.status === "countered" && <p className="mt-1">Counter sent{offer.actedBy ? ` by ${offer.actedBy}` : ""}. Waiting on the buyer.</p>}
      {offer.status === "countered" && ebayLink && <p className="mt-2">{ebayLink}</p>}
      {offer.status === "gone" && <p className="mt-1 text-brand-ink/60">This offer is no longer open on {answerOn?.name ?? "eBay"}.</p>}
      {stillOpen && answerOn && (
        <p className="mt-2">
          {answerOn.url ? <a href={answerOn.url} target="_blank" rel="noreferrer" className={`${"px-3 py-1.5 rounded border text-sm"} border-brand-ink bg-brand-ink text-white inline-block`}>Answer it on {answerOn.name}</a> : `Answer it on ${answerOn.name}.`}
        </p>
      )}
      {offer.status === "failed" && offer.error && <p className="mt-1 text-red-700">{offer.error}</p>}
      {err && <p className="mt-1 text-red-700">{err}</p>}
      {open && !confirm && (
        <div className="flex flex-wrap gap-2 mt-2">
          <button type="button" disabled={busy} onClick={() => setConfirm("offer_accept")} className={`${btn} border-brand-ink bg-brand-ink text-white`}>Accept {money(offer.amount)}</button>
          {offer.quantity === 1 && <button type="button" disabled={busy} onClick={() => setConfirm("offer_counter")} className={`${btn} border-brand-ink`}>Counter</button>}
          <button type="button" disabled={busy} onClick={() => setConfirm("offer_decline")} className={`${btn} border-brand-ink/30`}>Decline</button>
          {ebayLink}
        </div>
      )}
      {open && confirm === "offer_counter" && (
        <form
          className="mt-3 space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (counter.ok && !busy) act("offer_counter");
          }}
        >
          <label className="flex items-center gap-2">
            <span>Your counter $</span>
            <input value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" autoFocus placeholder="0.00" className="w-28 border border-brand-ink/20 rounded px-2 py-1" />
          </label>
          <label className="block">
            <span className="text-xs text-brand-ink/60">Note to the buyer (optional) · {note.length}/{COUNTER_NOTE_MAX}</span>
            <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={COUNTER_NOTE_MAX} className="w-full border border-brand-ink/20 rounded p-2" />
          </label>
          {price.trim() && !counter.ok && <p className="text-red-700">{counter.error}</p>}
          {counter.ok && <p className="text-xs text-brand-ink/60">If the buyer accepts, it&apos;s sold at this price.</p>}
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={busy || !counter.ok} className={`${btn} border-brand-ink bg-brand-ink text-white`}>{busy ? "Sending…" : counter.ok ? `Send counter of $${counter.price.toFixed(2)}` : "Send counter"}</button>
            <button type="button" disabled={busy} onClick={() => setConfirm(null)} className={`${btn} border-brand-ink/30`}>Cancel</button>
          </div>
        </form>
      )}
      {open && confirm && confirm !== "offer_counter" && (
        <div className="flex flex-wrap items-center gap-2 mt-2">
          <span>{confirm === "offer_accept" ? `Sell for ${money(offer.amount)}? This can't be undone.` : "Decline this offer?"}</span>
          <button type="button" disabled={busy} onClick={() => act(confirm)} className={`${btn} border-brand-ink bg-brand-ink text-white`}>{busy ? "Sending…" : confirm === "offer_accept" ? "Yes, accept" : "Yes, decline"}</button>
          <button type="button" disabled={busy} onClick={() => setConfirm(null)} className={`${btn} border-brand-ink/30`}>No</button>
        </div>
      )}
    </div>
  );
}
