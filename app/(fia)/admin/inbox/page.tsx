// /admin/inbox — the customer inbox (Phase COMMS-1): eBay buyer
// conversations and eBay's own notices, sorted into Needs reply / Waiting /
// Resolved. A reply typed in the eBay app moves the case to Waiting on the
// next sync, so this list stays true wherever Todd answers.

import Link from "next/link";
import { CASE_KINDS, CASE_SORTS, CASE_TABS, commsReady, defaultSort, listCases, type CaseKindFilter, type CaseSort, type CaseTab } from "@/lib/comms/cases";
import { InboxList } from "./InboxList";
import { listActivity } from "@/lib/comms/email-ingest";
import { ResolveOlder, SyncNow } from "./[id]/CaseControls";
import { deskCounts } from "@/lib/comms/actions";
import { claimCounts } from "@/lib/comms/claims";
import { noteCounts } from "@/lib/comms/ship-notes";
import { suggestedCount } from "@/lib/comms/junk";

export const dynamic = "force-dynamic";

const TAB_LABEL: Record<CaseTab, string> = { needs_reply: "Needs reply", waiting: "Waiting", resolved: "Resolved" };

const SORT_LABEL: Record<CaseSort, string> = { waiting: "Longest waiting", newest: "Newest first", oldest: "Oldest first", buyer: "Buyer A–Z", item: "Item A–Z" };
const KIND_LABEL: Record<CaseKindFilter, string> = { all: "Everything", buyers: "Buyer messages", offers: "Offers", ebay: "eBay notices", buying: "Selling to me" };
const ACTIVITY_LABEL: Record<string, string> = { offer_reminder: "Offer reminder", offer_ended: "Offer ended", feedback: "Rated", ship_reminder: "Ship reminder", shipment_status: "Shipping update", payout: "Payout", digest: "Likes", promo: "Promotion", spam: "Spam", junk: "Junk", case_update: "Case update" };

export default async function InboxPage({ searchParams }: { searchParams: { tab?: string; sort?: string; kind?: string; q?: string } }) {
  const ready = await commsReady();
  if (!ready.tables) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-8">
        <h1 className="font-marker text-2xl mb-3">Inbox</h1>
        <p className="text-sm">The inbox tables aren&apos;t in this database yet. Run <code>npm run db:migrate</code>, then reload.</p>
      </div>
    );
  }
  if (searchParams.tab === "activity") {
    let activity: Awaited<ReturnType<typeof listActivity>> = [];
    try {
      activity = await listActivity();
    } catch {
      activity = []; // table not migrated yet
    }
    return (
      <div className="max-w-3xl mx-auto px-4 py-6">
        <h1 className="font-marker text-2xl mb-4">Inbox</h1>
        <nav className="flex flex-wrap gap-2 mb-4 text-sm">
          {CASE_TABS.map((t) => (
            <Link key={t} href={`/admin/inbox?tab=${t}`} className="px-3 py-1.5 rounded-full border border-brand-ink/20 hover:border-brand-ink/50">{TAB_LABEL[t]}</Link>
          ))}
          <span className="px-3 py-1.5 rounded-full border bg-brand-ink text-white border-brand-ink">Activity</span>
        </nav>
        <p className="text-sm text-brand-ink/60 mb-3">Marketplace notifications that need no reply. Kept for reference. Wrongly filed as junk? Turn its filter off on <Link href="/admin/inbox/junk" className="underline">Junk filters</Link>.</p>
        {activity.length === 0 ? (
          <p className="text-sm text-brand-ink/60 py-8 text-center">Nothing yet.</p>
        ) : (
          <ul className="divide-y divide-brand-ink/10 border border-brand-ink/10 rounded bg-white text-sm">
            {activity.map((a) => (
              <li key={a.id} className="px-3 py-2 flex items-baseline gap-3">
                <span className="text-xs uppercase tracking-wide text-brand-earth w-16 shrink-0">{a.venue}</span>
                <span className="min-w-0 flex-1 truncate">
                  <span className="font-medium">{ACTIVITY_LABEL[a.kind] ?? a.kind}</span>
                  {a.amount ? ` $${a.amount}` : ""}
                  {a.title ? ` — ${a.title}` : ""}
                  {a.username ? ` (@${a.username})` : ""}
                </span>
                <span className="text-xs text-brand-ink/60 shrink-0">{a.at ? new Date(a.at).toLocaleDateString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric" }) : ""}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  }
  const tab: CaseTab = (CASE_TABS as readonly string[]).includes(searchParams.tab ?? "") ? (searchParams.tab as CaseTab) : "needs_reply";
  const sort: CaseSort = (CASE_SORTS as readonly string[]).includes(searchParams.sort ?? "") ? (searchParams.sort as CaseSort) : defaultSort(tab);
  const kind: CaseKindFilter = (CASE_KINDS as readonly string[]).includes(searchParams.kind ?? "") ? (searchParams.kind as CaseKindFilter) : "all";
  const q = (searchParams.q ?? "").trim();
  const { cases, counts, buyingWaiting } = await listCases(tab, { sort, kind, q });
  const desk = await deskCounts();
  const claim = await claimCounts();
  const notes = await noteCounts();
  const junkSuggested = await suggestedCount();

  return (
    <div className="max-w-3xl mx-auto px-4 py-6">
      <div className="flex items-center justify-between gap-3 mb-4">
        <h1 className="font-marker text-2xl">Inbox</h1>
        {ready.scope && <SyncNow />}
      </div>

      {!ready.scope && (
        <div className="mb-4 border border-brand-yellow bg-brand-yellow/10 rounded p-3 text-sm">
          eBay hasn&apos;t granted messaging to this app yet, so nothing is syncing.{" "}
          <Link href="/admin/ebay/sales/connect" className="underline font-medium">Reconnect eBay</Link> once and messages start arriving within ten minutes.
        </div>
      )}

      {claim.fileNow > 0 && (
        <div className={`mb-4 border rounded p-3 text-sm ${claim.closing ? "border-red-700/50 bg-red-50" : "border-brand-ink/15 bg-white"}`}>
          {claim.fileNow} shipping claim{claim.fileNow === 1 ? "" : "s"} can be filed now{claim.closing ? `; ${claim.closing} close${claim.closing === 1 ? "s" : ""} within 10 days` : ""}.{" "}
          <Link href="/admin/inbox/claims" className="underline font-medium">Open claims</Link>
        </div>
      )}
      {(notes.ready > 0 || notes.attention > 0) && (
        <div className={`mb-4 border rounded p-3 text-sm ${notes.attention ? "border-red-700/50 bg-red-50" : "border-brand-ink/15 bg-white"}`}>
          {notes.ready > 0 && <span>{notes.ready} Standard Envelope note{notes.ready === 1 ? " is" : "s are"} ready to send. </span>}
          {notes.attention > 0 && <span className="text-red-700">{notes.attention} didn&apos;t send or couldn&apos;t be confirmed. </span>}
          <Link href="/admin/inbox/notes" className="underline font-medium">Open notes</Link>
        </div>
      )}
      {(desk.queued > 0 || desk.attention > 0) && (
        <div className={`mb-4 border rounded p-3 text-sm ${desk.attention ? "border-red-700/50 bg-red-50" : "border-brand-ink/15 bg-white"}`}>
          {desk.queued > 0 && <span>{desk.queued} approved repl{desk.queued === 1 ? "y is" : "ies are"} waiting for your desk. Open the extension&apos;s Inbox panel to send. </span>}
          {desk.attention > 0 && (
            <span className="text-red-700">
              {desk.attention} didn&apos;t send or couldn&apos;t be confirmed.{" "}
              {desk.attentionCaseId && <Link href={`/admin/inbox/${desk.attentionCaseId}`} className="underline font-medium">Open {desk.attention === 1 ? "it" : "the first"}</Link>}
            </span>
          )}
        </div>
      )}

      <nav className="flex flex-wrap gap-2 mb-4 text-sm">
        {CASE_TABS.map((t) => (
          <Link
            key={t}
            href={`/admin/inbox?tab=${t}${kind === "buying" ? "&kind=buying" : ""}`}
            className={`px-3 py-1.5 rounded-full border ${t === tab ? "bg-brand-ink text-white border-brand-ink" : "border-brand-ink/20 hover:border-brand-ink/50"}`}
          >
            {TAB_LABEL[t]} <span className="opacity-70">{counts[t] ?? 0}</span>
          </Link>
        ))}
        <Link href="/admin/inbox?tab=activity" className="px-3 py-1.5 rounded-full border border-brand-ink/20 hover:border-brand-ink/50">Activity</Link>
        <Link href="/admin/inbox?tab=needs_reply&kind=buying" className={`px-3 py-1.5 rounded-full border ${kind === "buying" ? "bg-brand-ink text-white border-brand-ink" : buyingWaiting > 0 ? "border-brand-yellow bg-brand-yellow/30 hover:border-brand-ink/50" : "border-brand-ink/20 hover:border-brand-ink/50"}`}>
          Selling to me <span className="opacity-70">{buyingWaiting}</span>
        </Link>
        <Link href="/admin/inbox/buying" className="px-3 py-1.5 rounded-full border border-brand-ink/20 hover:border-brand-ink/50">Buying board</Link>
        <Link href="/admin/inbox/offers" className="px-3 py-1.5 rounded-full border border-brand-ink/20 hover:border-brand-ink/50">Offer rule</Link>
        <Link href="/admin/inbox/claims" className="px-3 py-1.5 rounded-full border border-brand-ink/20 hover:border-brand-ink/50">Claims</Link>
        <Link href="/admin/inbox/notes" className="px-3 py-1.5 rounded-full border border-brand-ink/20 hover:border-brand-ink/50">Envelope note</Link>
        <Link href="/admin/inbox/report" className="px-3 py-1.5 rounded-full border border-brand-ink/20 hover:border-brand-ink/50">Problem report</Link>
        <Link href="/admin/inbox/junk" className={`px-3 py-1.5 rounded-full border hover:border-brand-ink/50 ${junkSuggested > 0 ? "border-brand-yellow bg-brand-yellow/30" : "border-brand-ink/20"}`}>
          Junk filters{junkSuggested > 0 && <span className="opacity-70"> {junkSuggested} suggested</span>}
        </Link>
      </nav>

      <form method="get" action="/admin/inbox" className="flex flex-wrap items-center gap-2 mb-3 text-sm">
        <input type="hidden" name="tab" value={tab} />
        <input type="search" name="q" defaultValue={q} placeholder="Buyer, item or text" className="border border-brand-ink/20 rounded px-2 py-1.5 flex-1 min-w-[10rem]" />
        <select name="sort" defaultValue={sort} className="border border-brand-ink/20 rounded px-2 py-1.5 bg-white">
          {CASE_SORTS.map((x) => (
            <option key={x} value={x}>{SORT_LABEL[x]}</option>
          ))}
        </select>
        <select name="kind" defaultValue={kind} className="border border-brand-ink/20 rounded px-2 py-1.5 bg-white">
          {CASE_KINDS.map((x) => (
            <option key={x} value={x}>{KIND_LABEL[x]}</option>
          ))}
        </select>
        <button type="submit" className="px-3 py-1.5 rounded border border-brand-ink/20 hover:border-brand-ink/50">Apply</button>
      </form>

      {tab === "needs_reply" && cases.length > 0 && (
        <div className="mb-3">
          <ResolveOlder days={7} />
        </div>
      )}

      {cases.length === 0 ? (
        <p className="text-sm text-brand-ink/60 py-8 text-center">{q || kind !== "all" ? "Nothing matches." : tab === "needs_reply" ? "Nothing is waiting on you." : "Nothing here."}</p>
      ) : (
        <InboxList cases={cases} tab={tab} />
      )}
    </div>
  );
}
