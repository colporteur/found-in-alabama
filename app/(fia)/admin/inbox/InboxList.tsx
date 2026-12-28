"use client";

// The inbox list with tick boxes: select some or all, then move them.

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { CaseListRow } from "@/lib/comms/cases";
import { JUNK_KINDS } from "@/lib/comms/junk-core";

function ago(v: string | null): string {
  if (!v) return "";
  const mins = Math.max(0, Math.round((Date.now() - new Date(v).getTime()) / 60000));
  if (mins < 60) return `${mins}m`;
  if (mins < 48 * 60) return `${Math.round(mins / 60)}h`;
  return `${Math.round(mins / 1440)}d`;
}

function left(v: string): string {
  const mins = Math.round((new Date(v).getTime() - Date.now()) / 60000);
  if (mins <= 0) return "expiring";
  return mins < 60 ? `${mins}m left` : `${Math.round(mins / 60)}h left`;
}

const VENUE: Record<string, string> = { depop: "Depop", poshmark: "Poshmark", mercari: "Mercari", whatnot: "Whatnot", hip: "HipPostcard", etsy: "Etsy" };

const MOVES: { state: string; label: string }[] = [
  { state: "resolved", label: "Resolved" },
  { state: "waiting", label: "Waiting" },
  { state: "needs_reply", label: "Needs reply" },
];

export function InboxList({ cases, tab }: { cases: CaseListRow[]; tab: string }) {
  const router = useRouter();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  // Which of these are already on the To-Do list. Filled in after the page
  // loads; if the To-Do app can't be reached the badges just don't show.
  const [onTodo, setOnTodo] = useState<Set<string>>(new Set());
  useEffect(() => {
    let gone = false;
    fetch("/api/admin/inbox/todo")
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { tasks?: { ref: string }[] } | null) => {
        if (!gone && j?.tasks) setOnTodo(new Set(j.tasks.map((t) => t.ref)));
      })
      .catch(() => {});
    return () => {
      gone = true;
    };
  }, []);
  const all = cases.length > 0 && picked.size === cases.length;

  function toggle(id: string) {
    setPicked((p) => {
      const n = new Set(p);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }

  async function move(state: string) {
    setBusy(true);
    setNote(null);
    try {
      const res = await fetch("/api/admin/inbox", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "set_state", ids: [...picked], state }),
      });
      const j = (await res.json()) as { moved?: number; error?: string };
      setNote(j.error ?? `${j.moved ?? 0} moved`);
      setPicked(new Set());
      router.refresh();
    } catch {
      setNote("That didn't work — nothing was moved.");
    } finally {
      setBusy(false);
    }
  }

  const junkable = cases.filter((c) => picked.has(c.id) && JUNK_KINDS.has(c.kind));

  async function junk() {
    setBusy(true);
    setNote(null);
    try {
      const res = await fetch("/api/admin/inbox", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "junk", ids: junkable.map((c) => c.id) }),
      });
      const j = (await res.json()) as { marked?: number; filters?: number; alsoCleared?: number; error?: string };
      setNote(
        j.error ??
          `${j.marked ?? 0} filed as junk; ${j.filters ? `${j.filters} filter${j.filters === 1 ? "" : "s"} on` : "no filter added"}${j.alsoCleared ? `, ${j.alsoCleared} more like ${j.alsoCleared === 1 ? "it" : "them"} cleared` : ""}`
      );
      setPicked(new Set());
      router.refresh();
    } catch {
      setNote("That didn't work. Reload to see what was filed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 text-sm mb-2 min-h-[2.25rem]">
        <label className="flex items-center gap-2 px-2 py-1 cursor-pointer">
          <input type="checkbox" checked={all} onChange={() => setPicked(all ? new Set() : new Set(cases.map((c) => c.id)))} className="h-4 w-4" />
          Select all
        </label>
        {picked.size > 0 && (
          <>
            <span className="text-brand-ink/60">{picked.size} selected — move to</span>
            {MOVES.filter((m) => m.state !== tab).map((m) => (
              <button key={m.state} type="button" disabled={busy} onClick={() => move(m.state)} className="px-3 py-1 rounded border border-brand-ink/20 hover:border-brand-ink/50 disabled:opacity-50">
                {m.label}
              </button>
            ))}
            {junkable.length > 0 && (
              <button type="button" disabled={busy} onClick={junk} title="File as junk and filter the same notice from now on. Offers and buying submissions are left alone." className="px-3 py-1 rounded border border-red-700/40 text-red-700 hover:border-red-700 disabled:opacity-50">
                Junk{junkable.length < picked.size ? ` (${junkable.length})` : ""}
              </button>
            )}
          </>
        )}
        {note && <span className="text-brand-ink/60">{note}</span>}
      </div>
      <ul className="divide-y divide-brand-ink/10 border border-brand-ink/10 rounded bg-white">
        {cases.map((c) => (
          <li key={c.id} className="flex items-stretch">
            <label className="flex items-center pl-3 pr-1 cursor-pointer">
              <input type="checkbox" checked={picked.has(c.id)} onChange={() => toggle(c.id)} className="h-4 w-4" aria-label={`Select ${c.buyerUsername ?? "conversation"}`} />
            </label>
            <Link href={`/admin/inbox/${c.id}`} className="flex flex-1 min-w-0 gap-3 px-2 py-3 hover:bg-brand-ink/5">
              {c.thumbUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={c.thumbUrl} alt="" loading="lazy" className="h-14 w-14 rounded object-cover shrink-0 bg-brand-ink/5" />
              ) : (
                <span className="h-14 w-14 rounded shrink-0 bg-brand-ink/5" />
              )}
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline justify-between gap-3">
                  <span className="font-medium truncate">
                    {c.kind === "ebay_notice" ? "eBay" : c.buyerUsername ?? (c.kind === "offer" ? "Offer" : c.kind === "buy_offer" ? "Seller" : c.kind === "message" || c.kind === "comment" ? "Buyer" : "Notice")}
                    {c.kind === "buy_offer" && <span className="ml-2 text-xs px-1.5 py-0.5 rounded bg-brand-ink text-white">selling to you</span>}
                    {onTodo.has(c.id) && <span className="ml-2 text-xs px-1.5 py-0.5 rounded border border-green-800/40 text-green-800">on To-Do</span>}
                    {c.kind === "offer" && <span className="ml-2 text-xs px-1.5 py-0.5 rounded bg-brand-yellow/40">offer</span>}
                    <span className="ml-2 text-xs uppercase tracking-wide text-brand-earth">{c.venue}</span>
                  </span>
                  <span className={`text-xs shrink-0 ${tab === "needs_reply" && c.dueAt ? "text-red-700 font-medium" : "text-brand-ink/60"}`}>
                    {tab === "needs_reply" ? (c.dueAt ? left(c.dueAt) : `waiting ${ago(c.lastInboundAt)}`) : ago(c.lastMessageAt)}
                  </span>
                </span>
                {c.title && <span className="block text-sm truncate">{c.title}</span>}
                {c.preview && <span className="block text-sm text-brand-ink/60 truncate">{c.preview}</span>}
              </span>
            </Link>
            {c.openUrl && (
              // Answered on the marketplace: straight there in a new tab, the inbox stays open here.
              <a href={c.openUrl} target="_blank" rel="noreferrer" title={`Open on ${VENUE[c.venue] ?? c.venue} in a new tab`} className="flex items-center shrink-0 my-3 mr-3 px-3 rounded border border-brand-ink/20 hover:border-brand-ink/50 text-sm whitespace-nowrap">
                <span className="hidden sm:inline">Open on {VENUE[c.venue] ?? c.venue}&nbsp;</span>↗
              </a>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
