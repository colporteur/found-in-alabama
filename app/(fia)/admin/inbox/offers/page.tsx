// /admin/inbox/offers — the offer rule: its settings and what it has done.

import Link from "next/link";
import { getOfferSettings, recentOffers } from "@/lib/comms/ebay-offers";
import { OfferSettingsForm } from "./OfferSettingsForm";

export const dynamic = "force-dynamic";
export const metadata = { title: "Offer rule" };

const STATUS: Record<string, string> = { accepted: "Accepted", declined: "Declined", countered: "Countered", open: "Waiting on you", accepting: "Answering…", failed: "Answer failed", gone: "Ended" };
const money = (v: string | null) => (v == null ? "—" : `$${Number(v).toFixed(2)}`);
const when = (d: Date) => d.toLocaleString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

export default async function OfferRulePage() {
  const [settings, offers] = await Promise.all([getOfferSettings(), recentOffers(40)]);
  return (
    <div className="max-w-3xl mx-auto px-4 py-8">
      <Link href="/admin/inbox" className="text-sm text-brand-ink/60 hover:underline">← Inbox</Link>
      <h1 className="font-display text-3xl mt-2 mb-6">Offer rule</h1>
      <OfferSettingsForm initial={settings} />

      <h2 className="font-medium mt-10 mb-2">Recent offers</h2>
      {offers.length === 0 ? (
        <p className="text-sm text-brand-ink/60">No offers have been seen yet. eBay is checked every 10 minutes.</p>
      ) : (
        <ul className="text-sm divide-y divide-brand-ink/10 border border-brand-ink/10 rounded bg-white">
          {offers.map((o) => (
            <li key={o.id} className="p-3">
              <div className="flex flex-wrap justify-between gap-2">
                <span className="font-medium">{money(o.amount)} <span className="font-normal text-brand-ink/60">on {money(o.asking)}{o.original && o.asking && Number(o.original) > Number(o.asking) ? ` (was ${money(o.original)})` : ""} · floor {money(o.floor)}</span></span>
                <span className={o.status === "accepted" ? "text-green-800" : o.status === "failed" ? "text-red-700" : "text-brand-ink/70"}>{STATUS[o.status] ?? o.status}{o.actedBy ? ` · ${o.actedBy}` : ""}</span>
              </div>
              <div className="text-brand-ink/80 truncate">{o.caseId ? <Link href={`/admin/inbox/${o.caseId}`} className="hover:underline">{o.title ?? "Listing"}</Link> : o.title ?? "Listing"}</div>
              <div className="text-xs text-brand-ink/60">{o.buyer ?? "buyer"} · {when(o.createdAt)} · {o.reason}{o.error ? ` · ${o.error}` : ""}</div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
