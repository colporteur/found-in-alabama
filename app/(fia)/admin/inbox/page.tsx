// /admin/inbox — the customer inbox (Phase COMMS-1): eBay buyer
// conversations and eBay's own notices, sorted into Needs reply / Waiting /
// Resolved. A reply typed in the eBay app moves the case to Waiting on the
// next sync, so this list stays true wherever Todd answers.

import Link from "next/link";
import { CASE_TABS, commsReady, listCases, type CaseTab } from "@/lib/comms/cases";
import { ResolveOlder, SyncNow } from "./[id]/CaseControls";

export const dynamic = "force-dynamic";

const TAB_LABEL: Record<CaseTab, string> = { needs_reply: "Needs reply", waiting: "Waiting", resolved: "Resolved" };

function ago(d: Date | null): string {
  if (!d) return "";
  const mins = Math.max(0, Math.round((Date.now() - d.getTime()) / 60000));
  if (mins < 60) return `${mins}m`;
  if (mins < 48 * 60) return `${Math.round(mins / 60)}h`;
  return `${Math.round(mins / 1440)}d`;
}

export default async function InboxPage({ searchParams }: { searchParams: { tab?: string } }) {
  const ready = await commsReady();
  if (!ready.tables) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-8">
        <h1 className="font-marker text-2xl mb-3">Inbox</h1>
        <p className="text-sm">The inbox tables aren&apos;t in this database yet. Run <code>npm run db:migrate</code>, then reload.</p>
      </div>
    );
  }
  const tab: CaseTab = (CASE_TABS as readonly string[]).includes(searchParams.tab ?? "") ? (searchParams.tab as CaseTab) : "needs_reply";
  const { cases, counts } = await listCases(tab);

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

      <nav className="flex gap-2 mb-4 text-sm">
        {CASE_TABS.map((t) => (
          <Link
            key={t}
            href={`/admin/inbox?tab=${t}`}
            className={`px-3 py-1.5 rounded-full border ${t === tab ? "bg-brand-ink text-white border-brand-ink" : "border-brand-ink/20 hover:border-brand-ink/50"}`}
          >
            {TAB_LABEL[t]} <span className="opacity-70">{counts[t] ?? 0}</span>
          </Link>
        ))}
      </nav>

      {tab === "needs_reply" && cases.length > 0 && (
        <div className="mb-3">
          <ResolveOlder days={7} />
        </div>
      )}

      {cases.length === 0 ? (
        <p className="text-sm text-brand-ink/60 py-8 text-center">{tab === "needs_reply" ? "Nothing is waiting on you." : "Nothing here."}</p>
      ) : (
        <ul className="divide-y divide-brand-ink/10 border border-brand-ink/10 rounded bg-white">
          {cases.map((c) => (
            <li key={c.id}>
              <Link href={`/admin/inbox/${c.id}`} className="block px-3 py-3 hover:bg-brand-ink/5">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="font-medium truncate">
                    {c.kind === "ebay_notice" ? "eBay" : c.buyerUsername ?? "Buyer"}
                    <span className="ml-2 text-xs uppercase tracking-wide text-brand-earth">{c.venue}</span>
                  </span>
                  <span className="text-xs text-brand-ink/60 shrink-0">
                    {tab === "needs_reply" ? `waiting ${ago(c.lastInboundAt)}` : ago(c.lastMessageAt)}
                  </span>
                </div>
                {c.title && <div className="text-sm truncate">{c.title}</div>}
                {c.preview && <div className="text-sm text-brand-ink/60 truncate">{c.preview}</div>}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
