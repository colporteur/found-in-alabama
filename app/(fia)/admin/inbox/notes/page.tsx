// /admin/inbox/notes — Todd's note to buyers whose order went by eBay
// Standard Envelope (COMMS-6d): the setting, the wording, what is waiting
// and what went out.

import Link from "next/link";
import { getNoteSettings, listNotes, type NoteRow } from "@/lib/comms/ship-notes";
import { NoteButtons, NoteSettingsForm, SendAll } from "./NoteControls";

export const dynamic = "force-dynamic";
export const metadata = { title: "Standard Envelope note" };

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "");
const STATUS: Record<string, string> = { ready: "Ready to send", failed: "Didn't send", unconfirmed: "Not confirmed", sending: "Sending…", sent: "Sent", skipped: "No note" };

function Note({ n }: { n: NoteRow }) {
  const bad = n.status === "failed" || n.status === "unconfirmed";
  return (
    <div className={`border rounded p-3 bg-white text-sm ${bad ? "border-red-700/50" : "border-brand-ink/15"}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="font-medium truncate">{n.buyer ?? "Buyer"} · {n.itemTitle ?? "Order"}</span>
        <span className={bad ? "text-red-700" : "text-brand-ink/60"}>{STATUS[n.status] ?? n.status}{n.status === "sent" ? ` ${when(n.sentAt)}${n.sentBy === "auto" ? " · automatic" : ""}` : ""}</span>
      </div>
      {n.reason && <p className={`mt-1 ${bad ? "text-red-700" : "text-brand-ink/60"}`}>{n.reason}</p>}
      {n.body && n.status !== "sent" && n.status !== "skipped" && <p className="mt-2 whitespace-pre-wrap break-words text-brand-ink/80">{n.body}</p>}
      <div className="mt-2 flex flex-wrap items-center gap-3 text-xs">
        <NoteButtons id={n.id} status={n.status} />
        {n.caseId && <Link href={`/admin/inbox/${n.caseId}`} className="underline">The conversation</Link>}
      </div>
    </div>
  );
}

export default async function NotesPage() {
  const [settings, v] = await Promise.all([getNoteSettings(), listNotes()]);
  const ready = v.waiting.filter((n) => n.status === "ready").length;
  return (
    <div className="max-w-3xl mx-auto px-4 py-8 space-y-6">
      <div>
        <Link href="/admin/inbox" className="text-sm text-brand-ink/60 hover:underline">← Inbox</Link>
        <h1 className="font-display text-3xl mt-2 mb-2">Standard Envelope note</h1>
        <p className="text-sm text-brand-ink/70">A short eBay message to a buyer whose order just went by Standard Envelope, so the empty tracking doesn&apos;t worry them. One per buyer; none to a buyer who has already written about the order, and none for anything shipped before you turn it on.</p>
      </div>
      {!v.ready && <p className="text-sm border border-brand-yellow bg-brand-yellow/10 rounded p-3">The notes table isn&apos;t on this database yet. Run <code>npm run db:migrate</code> and reload.</p>}
      <section className="border border-brand-ink/15 rounded p-4 bg-white/60">
        <NoteSettingsForm initial={settings} />
      </section>
      {v.waiting.length > 0 && (
        <section className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xs uppercase tracking-wider text-brand-earth">Waiting</h2>
            {ready > 0 && <SendAll count={ready} />}
          </div>
          {v.waiting.map((n) => <Note key={n.id} n={n} />)}
        </section>
      )}
      {v.recent.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-xs uppercase tracking-wider text-brand-earth">Recent · {v.sent30} sent in 30 days</h2>
          {v.recent.map((n) => <Note key={n.id} n={n} />)}
        </section>
      )}
    </div>
  );
}
