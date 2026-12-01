// /admin/inbox/claims — shipping-protection claims being tracked (COMMS-6b).
// The dates and the facts to file with; filing itself is on eBay or USPS.

import Link from "next/link";
import { listClaims } from "@/lib/comms/claims";
import { windowState } from "@/lib/comms/claims-core";
import { ClaimStatusControls, CopyLine } from "./ClaimControls";

export const dynamic = "force-dynamic";
export const metadata = { title: "Shipping claims" };

const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", year: "numeric" }) : "—");
const money = (n: number | null) => (n == null ? "—" : `$${n.toFixed(2)}`);
const STATUS: Record<string, string> = { waiting: "Not filed yet", filed: "Filed", paid: "Paid", denied: "Denied", dropped: "Dropped" };

export default async function ClaimsPage() {
  const claims = await listClaims();
  const now = new Date();
  return (
    <div className="max-w-3xl mx-auto px-4 py-8">
      <Link href="/admin/inbox" className="text-sm text-brand-ink/60 hover:underline">← Inbox</Link>
      <h1 className="font-display text-3xl mt-2 mb-2">Shipping claims</h1>
      <p className="text-sm text-brand-ink/70 mb-6">Start one from an order on an inbox case (&ldquo;Never arrived&rdquo; or &ldquo;Arrived damaged&rdquo;). This page works out who covers the package and when the claim can be filed, and keeps what the form will ask for. You file it on their site.</p>
      {claims.length === 0 && <p className="text-sm text-brand-ink/60">No claims are being tracked.</p>}
      <div className="space-y-4">
        {claims.map((c) => {
          const o = c.order;
          const p = c.plan;
          const w = c.status === "waiting" ? windowState(c.earliest ? new Date(c.earliest) : null, c.latest ? new Date(c.latest) : null, now) : null;
          const line =
            w === "too_early" ? `Can be filed from ${day(c.earliest)} (until ${day(c.latest)}).`
            : w === "open" ? `Can be filed now, until ${day(c.latest)}.`
            : w === "closing" ? `File soon: the window closes ${day(c.latest)}.`
            : w === "closed" ? `The filing window closed ${day(c.latest)}.`
            : c.status === "filed" ? `Filed ${day(c.filedAt)}.`
            : c.status === "paid" ? `Paid ${money(c.paidAmount)}.`
            : "";
          return (
            <div key={c.id} className={`border rounded p-4 bg-white ${w === "closing" ? "border-red-700/50" : w === "open" ? "border-brand-ink/50" : "border-brand-ink/15"}`}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="font-medium">{o?.lines[0]?.title ?? "Order"}{o && o.lines.length > 1 ? ` and ${o.lines.length - 1} more` : ""}</span>
                <span className="text-sm text-brand-ink/70">{STATUS[c.status] ?? c.status} · {c.reason === "damaged" ? "arrived damaged" : "never arrived"}</span>
              </div>
              <p className="text-sm mt-1">{p?.program ?? c.route}{c.amount != null ? ` · claim ${money(c.amount)}` : ""}</p>
              {line && <p className={`text-sm mt-1 ${w === "closing" || w === "closed" ? "text-red-700" : ""}`}>{line}</p>}
              {o && (c.status === "waiting" || c.status === "filed") && (
                <div className="mt-3 text-sm space-y-1">
                  <CopyLine label="Buyer" value={o.buyerName} />
                  <CopyLine label="Username" value={o.buyerUsername} />
                  <CopyLine label="Tracking" value={o.trackingNumber} />
                  <CopyLine label="Order number" value={o.venueOrderId} />
                  {o.lines.map((l, i) => <CopyLine key={i} label={o.lines.length > 1 ? `Item ${i + 1}` : "Item number"} value={l.ebayItemId} />)}
                  <CopyLine label="Sold price" value={o.itemTotal == null ? null : o.itemTotal.toFixed(2)} />
                  <div className="flex items-baseline gap-2"><span className="w-28 shrink-0 text-brand-ink/60">Shipped</span><span>{day(o.shippedAt)}{o.labelVia === "pirate_ship" ? " · Pirate Ship label" : ""}</span></div>
                </div>
              )}
              {p && c.status === "waiting" && (
                <div className="mt-3 text-sm">
                  <p>{p.fileHow} {p.fileUrl && <a href={p.fileUrl} target="_blank" rel="noreferrer" className="underline font-medium">Open the page</a>}</p>
                  <ul className="list-disc pl-5 mt-1 text-brand-ink/70 space-y-0.5">{p.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
                </div>
              )}
              <div className="mt-2 flex flex-wrap gap-3 text-sm">
                {c.caseId && <Link href={`/admin/inbox/${c.caseId}`} className="underline">The buyer&apos;s conversation</Link>}
                {o?.venue === "ebay" && o.venueOrderId && <a href={`https://www.ebay.com/mesh/ord/details?orderid=${encodeURIComponent(o.venueOrderId)}`} target="_blank" rel="noreferrer" className="underline">Order on eBay</a>}
              </div>
              <ClaimStatusControls id={c.id} status={c.status} claimRef={c.claimRef} paidAmount={c.paidAmount} note={c.note} canFile={w === "open" || w === "closing"} />
            </div>
          );
        })}
      </div>
    </div>
  );
}
