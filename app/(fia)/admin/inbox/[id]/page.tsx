// /admin/inbox/[id] — one conversation: the thread, the order it's about
// (links, ship date, tracking with a copy button, feedback window), the
// buyer's history, and the reply box.

import Link from "next/link";
import { notFound } from "next/navigation";
import { getCase } from "@/lib/comms/cases";
import { hasShelfItem, itemForCase, soldMercariItem } from "@/lib/comms/case-item";
import { feedbackLink } from "@/lib/comms/feedback-link-core";
import { REPLY_MAX, feedbackWindow, isStandardEnvelope, noticeLink } from "@/lib/comms/ebay-core";
import { trackingUrl } from "@/lib/tes/pirate-ship";
import { CaseControls, CopyAndOpen, CopyButton, DeskStatus, OfferPanel } from "./CaseControls";
import { offerForCase } from "@/lib/comms/ebay-offers";
import { ebayOffersUrl } from "@/lib/comms/ebay-offers-core";
import { claimsForOrders } from "@/lib/comms/claims";
import { StartClaim } from "../claims/ClaimControls";
import { problemFor, refundsForOrders } from "@/lib/comms/problems";
import { KIND_LABEL } from "@/lib/comms/problems-core";
import { ProblemControls, RefundBox } from "../report/ProblemControls";
import { actionsForCase, deskSeen } from "@/lib/comms/actions";
import { isSendVenue, replyLimit } from "@/lib/comms/ext-core";
import { venueName } from "@/lib/comms/email-core";
import { offerForCase as buyOfferForCase } from "@/lib/buying/offers";
import { BUY_ADDRESS, BUY_BRAND, HANDOVER_LABEL, PAY_LABEL, SHIP_SERVICE_LABEL, askingText, whereText } from "@/lib/buying/core";
import { BuyReply } from "./BuyReply";
import { TodoControls } from "./TodoControls";
import { TODO_URL } from "@/lib/comms/todo";
import { todoTitle } from "@/lib/comms/todo-core";
import { JunkControls } from "../junk/JunkControls";
import { junkForCase } from "@/lib/comms/junk";
import { JUNK_KINDS } from "@/lib/comms/junk-core";
import { dealForCase } from "@/lib/buying/deal";
import { DealPanel } from "../buying/DealPanel";
import { estimateForOffer } from "@/lib/buying/estimate";
import { RECOMMENDATION_LABEL } from "@/lib/buying/estimate-core";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STATE_LABEL: Record<string, string> = { needs_reply: "Needs reply", waiting: "Waiting", resolved: "Resolved" };

function when(d: Date | string | null): string {
  if (!d) return "";
  return new Date(d).toLocaleString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}
function day(d: Date | string | null): string {
  if (!d) return "—";
  return new Date(d).toLocaleDateString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", year: "numeric" });
}

export default async function CasePage({ params }: { params: { id: string } }) {
  if (!UUID.test(params.id)) notFound();
  const detail = await getCase(params.id);
  if (!detail) notFound();
  const { c, messages, orders, buyerOrderCount, buyerCaseCount, listing } = detail;
  // Which bin the item is in, so it can be pulled without a trip to Nifty.
  const item = hasShelfItem(c) ? await itemForCase(c) : null;
  const HOW: Record<string, string> = { listing: "from the listing", title: "matched by title", "title start": "matched by the start of the title" };
  const isBuyerThread = c.venue === "ebay" && c.kind === "message";
  // Mail to the shops' own addresses (COMMS-6e): answered from Todd's mail app.
  // Marked as junk, or caught by a junk filter (JUNK-1).
  const junk = JUNK_KINDS.has(c.kind) ? await junkForCase(c.id) : null;
  const isSiteMail = c.venue === "fia" || c.venue === "tes" || c.venue === "rnr";
  const mailHref = isSiteMail && c.openUrl && /^mailto:[^\s<>"']+$/.test(c.openUrl) ? c.openUrl : null;
  // Venues with no API: an approved reply waits for the desk extension.
  const canQueue = isSendVenue(c.venue) && (c.kind === "message" || c.kind === "comment") && !!c.openUrl && /^https:\/\//.test(c.openUrl);
  const [latestAction] = c.venue === "ebay" ? [] : await actionsForCase(c.id);
  const seen = latestAction ? await deskSeen().catch(() => null) : null;
  // eBay offers are answered here; Whatnot and Mercari ones (COMMS-5b) on their own pages.
  const offer = c.kind === "offer" ? await offerForCase(c.id) : null;
  const claims = await claimsForOrders(orders.map((o) => o.id));
  // What went wrong, for the problem report (COMMS-6c). Buyer conversations only.
  const canMark = c.kind === "message" || c.kind === "comment";
  const problem = canMark ? await problemFor(c.id, orders.map((o) => o.id)) : null;
  const problemOrder = orders.find((o) => o.matchesListing) ?? orders[0] ?? null;
  // Where to leave this buyer feedback, on marketplaces that let a seller do it.
  const feedback =
    c.kind === "message" || c.kind === "comment" || c.kind === "offer"
      ? feedbackLink(c.venue, {
          ebayOrderId: (orders.find((o) => o.matchesListing && o.shippedAt) ?? orders.find((o) => o.shippedAt))?.venueOrderId ?? null,
          mercariItemId: c.venue === "mercari" ? await soldMercariItem(c, item?.title ?? null) : null,
          // Depop: only once they have bought something.
          buyer: buyerOrderCount > 0 ? c.buyerUsername : null,
        })
      : null;
  // Someone offering to sell to Todd through a We buy form (WE-BUY-1).
  const buy = c.kind === "buy_offer" ? await buyOfferForCase(c.id) : null;
  // What has been offered, agreed, shipped and paid on it (WE-BUY-2).
  const deal = buy ? await dealForCase(c.id) : null;
  // Claude's resale estimate, saved through the connector (WE-BUY-4). For Todd only.
  const est = buy ? await estimateForOffer(buy.id).catch(() => null) : null;
  // Refunds Todd has noted (COMMS-6f); they are sent on the marketplace, not from here.
  const refunds = await refundsForOrders(orders.map((o) => o.id));

  return (
    <div className="max-w-3xl mx-auto px-4 py-6 space-y-5">
      <div>
        <Link href={`/admin/inbox?tab=${c.state}`} className="text-sm text-brand-ink/60 hover:underline">← Inbox</Link>
        <h1 className="text-lg font-semibold mt-1">
          {c.kind === "ebay_notice" ? "eBay" : c.buyerUsername ?? venueName(c.venue)}
          <span className="ml-2 text-xs uppercase tracking-wide text-brand-earth">{c.venue}</span>
          <span className="ml-2 text-xs px-2 py-0.5 rounded-full border border-brand-ink/20 font-normal">{STATE_LABEL[c.state] ?? c.state}</span>
        </h1>
        {c.title && <p className="text-sm">{c.title}</p>}
        {feedback && (
          <p className="text-sm mt-1 flex flex-wrap items-center gap-2">
            <a href={feedback.url} target="_blank" rel="noreferrer" className="underline font-medium">{feedback.label} ↗</a>
            {feedback.copy && <CopyButton text={feedback.copy} label="Copy name" />}
            <span className="text-brand-ink/60">{feedback.hint}</span>
          </p>
        )}
        {item?.bin && (
          <p className="text-sm mt-1 flex flex-wrap items-center gap-2">
            <span className="px-2 py-0.5 rounded border border-brand-ink bg-brand-ink text-white font-medium">Bin {item.bin}</span>
            <CopyButton text={item.bin} />
            <span className="text-brand-ink/60">{HOW[item.how]}{item.how !== "listing" && item.title ? `: ${item.title}` : ""}</span>
          </p>
        )}
        {item && !item.bin && item.maybe.length > 0 && (
          <p className="text-sm mt-1 text-brand-ink/70">Bin: one of {item.maybe.join(", ")} — more than one item starts with this title.</p>
        )}
        <div className="flex flex-wrap gap-3 text-sm mt-1">
          {c.venue === "ebay" && c.refId && c.refType === "listing" && (
            <a href={`https://www.ebay.com/itm/${encodeURIComponent(c.refId)}`} target="_blank" rel="noreferrer" className="underline">Listing {c.refId}</a>
          )}
          {c.kind === "ebay_notice" && noticeLink(c.title) && (
            <a href={noticeLink(c.title)!.url} target="_blank" rel="noreferrer" className="underline font-medium">{noticeLink(c.title)!.label}</a>
          )}
          {c.venue === "ebay" ? (
            <a href="https://www.ebay.com/cnt/ViewMessage?group_type=CORE" target="_blank" rel="noreferrer" className="underline">eBay inbox</a>
          ) : (
            (isSiteMail ? mailHref && <a href={mailHref} className="underline font-medium">Reply by email</a> : c.openUrl && /^https:\/\//.test(c.openUrl) && <a href={c.openUrl} target="_blank" rel="noreferrer" className="underline font-medium">Open on {venueName(c.venue)}</a>)
          )}
          {c.dueAt && c.state === "needs_reply" && <span className="text-red-700">Expires {when(c.dueAt)}</span>}
          {c.buyerUsername && (
            <span className="text-brand-ink/60">
              {buyerOrderCount} order{buyerOrderCount === 1 ? "" : "s"} · {buyerCaseCount} other conversation{buyerCaseCount === 1 ? "" : "s"}
            </span>
          )}
        </div>
      </div>

      {buy && (
        <section className="border border-brand-ink/15 rounded bg-white p-3 text-sm space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-xs uppercase tracking-wider text-brand-earth">Selling to you · {BUY_BRAND[buy.site].name}</h2>
            <span className="text-brand-ink/60">Sent {when(buy.submittedAt)}</span>
          </div>
          <p className="text-lg font-semibold">{askingText(buy)}</p>
          <dl className="grid grid-cols-[auto,1fr] gap-x-4 gap-y-1">
            <dt className="text-brand-ink/60">Seller</dt>
            <dd>{buy.name} · <a href={`mailto:${buy.email}`} className="underline break-all">{buy.email}</a></dd>
            {whereText(buy) && (<><dt className="text-brand-ink/60">Location</dt><dd>{whereText(buy)}</dd></>)}
            {buy.handover && (<><dt className="text-brand-ink/60">Handover</dt><dd>{HANDOVER_LABEL[buy.handover]}</dd></>)}
            {buy.estWeightLb && (<><dt className="text-brand-ink/60">Est. weight</dt><dd>{Number(buy.estWeightLb)} lb</dd></>)}
            {buy.shipService && (<><dt className="text-brand-ink/60">Shipping est.</dt><dd>{buy.shipEstimate ? `About $${buy.shipEstimate}` : "Too heavy for the rate table"} by {SHIP_SERVICE_LABEL[buy.shipService]} (their choice; from your rate table)</dd></>)}
            {buy.site === "tes" && buy.askingPrice && (<><dt className="text-brand-ink/60">Shipping</dt><dd>{buy.shippingIncluded ? "Included in their price: they ship at their cost" : "Not included: you would send a label"}</dd></>)}
            <dt className="text-brand-ink/60">Pay by</dt>
            <dd>{buy.payPref ? PAY_LABEL[buy.payPref] : "No preference"}</dd>
            <dt className="text-brand-ink/60">Ownership</dt>
            <dd>Confirmed the items are theirs to sell</dd>
          </dl>
          {buy.photos.length > 0 ? (
            <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
              {buy.photos.map((p, i) => (
                <a key={p.url} href={p.url} target="_blank" rel="noreferrer">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.url} alt={`Photo ${i + 1}`} loading="lazy" className="h-32 w-full object-cover rounded border border-brand-ink/10" />
                </a>
              ))}
            </div>
          ) : (
            <p className="text-brand-ink/60">No photos came through with this one.</p>
          )}
          <p className="text-xs text-brand-ink/60">Their asking price is not an agreement. Nothing is offered or accepted until you reply.</p>
        </section>
      )}

      {listing?.imageUrl && (
        <section>
          <a href={`https://www.ebay.com/itm/${encodeURIComponent(listing.itemId)}`} target="_blank" rel="noreferrer" className="block">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={listing.imageUrl} alt={listing.title ?? "Listing photo"} className="w-full max-h-[70vh] object-contain rounded border border-brand-ink/10 bg-white" />
          </a>
          {listing.sku && listing.sku !== item?.bin && <p className="text-xs text-brand-ink/60 mt-1">Bin {listing.sku}</p>}
          {listing.images.length > 0 && (
            <div className="flex gap-2 overflow-x-auto mt-2">
              {listing.images.map((u) => (
                <a key={u} href={u} target="_blank" rel="noreferrer" className="shrink-0">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={u} alt="" loading="lazy" className="h-20 w-20 object-cover rounded border border-brand-ink/10" />
                </a>
              ))}
            </div>
          )}
        </section>
      )}

      {orders.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-xs uppercase tracking-wider text-brand-earth">Orders from this buyer</h2>
          {orders.map((o) => {
            const fb = feedbackWindow(o.shippedAt ? new Date(o.shippedAt) : null);
            const ese = isStandardEnvelope(o.trackingNumber);
            const track = o.trackingNumber ? (ese ? `https://parcelsapp.com/en/tracking/${encodeURIComponent(o.trackingNumber)}` : trackingUrl(o.trackingNumber, o.carrier)) : null;
            return (
              <div key={o.id} className={`border rounded p-3 text-sm bg-white ${o.matchesListing ? "border-brand-ink/40" : "border-brand-ink/10"}`}>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="font-medium">
                    {o.venueOrderId ? (
                      <a href={`https://www.ebay.com/mesh/ord/details?orderid=${encodeURIComponent(o.venueOrderId)}`} target="_blank" rel="noreferrer" className="underline">Order {o.venueOrderId}</a>
                    ) : (
                      "Order"
                    )}
                    {o.matchesListing && <span className="ml-2 text-xs text-brand-earth">this listing</span>}
                  </span>
                  <span className="text-brand-ink/60">{o.status.replace("_", " ")}{o.orderTotal ? ` · $${o.orderTotal}` : ""}</span>
                </div>
                <ul className="mt-1">
                  {o.lines.map((l, i) => (
                    <li key={i} className="truncate">
                      {l.title ?? "Item"}
                      {l.binSku && <span className="ml-2 text-xs text-brand-ink/60">bin {l.binSku}</span>}
                    </li>
                  ))}
                </ul>
                <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1">
                  <span>Sold {day(o.soldAt)}</span>
                  <span>Shipped {day(o.shippedAt)}</span>
                </div>
                {o.trackingNumber ? (
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <a href={track!} target="_blank" rel="noreferrer" className="underline break-all">{o.trackingNumber}</a>
                    <CopyButton text={o.trackingNumber} label="Copy number" />
                    <CopyButton text={track!} label="Copy link" />
                    {ese && <span className="text-xs px-2 py-0.5 rounded-full bg-brand-yellow/30">Standard Envelope — scans are sparse until delivery</span>}
                    {o.labelVia === "pirate_ship" && <span className="text-xs px-2 py-0.5 rounded-full border border-brand-ink/20">Pirate Ship label</span>}
                  </div>
                ) : (
                  <div className="mt-2 text-brand-ink/60">No tracking number on file.{o.labelVia === "pirate_ship" ? " The label was bought on Pirate Ship; its tracking hasn't reached eBay yet." : ""}</div>
                )}
                {o.shippedAt && o.status !== "cancelled" && (
                  <div className="mt-2 text-xs">
                    {claims.get(o.id) ? (
                      <Link href="/admin/inbox/claims" className="underline">Shipping claim: {claims.get(o.id)!.status === "waiting" ? "not filed yet" : claims.get(o.id)!.status}</Link>
                    ) : (
                      <StartClaim orderId={o.id} caseId={c.id} />
                    )}
                  </div>
                )}
                {o.status !== "cancelled" && (
                  <div className="mt-2 text-xs">
                    <RefundBox orderId={o.id} caseId={c.id} venue={venueName(c.venue)} total={o.orderTotal} recorded={refunds.get(o.id) ?? null} orderUrl={c.venue === "ebay" && o.venueOrderId ? `https://www.ebay.com/mesh/ord/details?orderid=${encodeURIComponent(o.venueOrderId)}` : null} />
                  </div>
                )}
                {fb && (
                  <div className="mt-2 text-brand-ink/70">
                    {fb.daysLeftAtLeast > 0
                      ? `Feedback window: open at least ${fb.daysLeftAtLeast} more day${fb.daysLeftAtLeast === 1 ? "" : "s"} (60 days from delivery; no earlier than ${day(fb.closesNoEarlierThan)}).`
                      : `Feedback window: 60 days from delivery — past ${day(fb.closesNoEarlierThan)} counting from the ship date, so it closes soon or has closed.`}
                  </div>
                )}
              </div>
            );
          })}
        </section>
      )}

      {canMark && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-brand-ink/60">
            {problem ? (problem.dismissed ? "Problem report: marked not a problem." : `Problem report: ${KIND_LABEL[problem.kind].toLowerCase()}${problem.source === "message" && !problem.kindBy ? " (read from the messages)" : ""}.`) : "Problem report:"}
          </span>
          <ProblemControls id={problem?.id ?? null} kind={problem?.kind ?? null} dismissed={problem?.dismissed} caseId={c.id} orderId={problemOrder?.id ?? null} />
        </div>
      )}

      <section className="space-y-2">
        <h2 className="text-xs uppercase tracking-wider text-brand-earth">Conversation</h2>
        {messages.length === 0 && <p className="text-sm text-brand-ink/60">No messages stored yet.</p>}
        {messages.map((m) => (
          <div key={m.id} className={`flex ${m.direction === "out" ? "justify-end" : "justify-start"}`}>
            <div className={`max-w-[85%] rounded px-3 py-2 text-sm whitespace-pre-wrap break-words ${m.direction === "out" ? "bg-brand-ink text-white" : "bg-white border border-brand-ink/10"}`}>
              {m.body || <span className="opacity-60">(eBay sent no text with this notice yet — it fills in on the next sync.)</span>}
              {m.media.length > 0 && (
                <div className="mt-1 text-xs opacity-80">
                  {m.media.map((x, i) =>
                    x.url && /^https:\/\//.test(x.url) ? (
                      <a key={i} href={x.url} target="_blank" rel="noreferrer" className="underline mr-2">{x.name ?? "attachment"}</a>
                    ) : (
                      <span key={i} className="mr-2">{x.name ?? "attachment"}</span>
                    )
                  )}
                </div>
              )}
              <div className="mt-1 text-[11px] opacity-60">{m.direction === "out" ? "You" : m.sender ?? (c.kind === "buy_offer" ? "Seller" : "Buyer")} · {when(m.sentAt)}</div>
            </div>
          </div>
        ))}
      </section>

      {offer && (
        <OfferPanel
          caseId={c.id}
          answerOn={c.venue === "ebay" ? null : { name: venueName(c.venue), url: c.openUrl && /^https:\/\//.test(c.openUrl) ? c.openUrl : null }}
          ebayUrl={c.venue === "ebay" ? ebayOffersUrl(offer.itemRef) : null}
          offer={{ id: offer.id, quantity: offer.quantity, amount: offer.amount, asking: offer.asking, original: offer.original, floor: offer.floor, verdict: offer.verdict, reason: offer.reason, status: offer.status, error: offer.error, expiresAt: offer.expiresAt?.toISOString() ?? null, actedBy: offer.actedBy }}
        />
      )}
      {latestAction && (
        <DeskStatus
          caseId={c.id}
          venue={venueName(c.venue)}
          deskSeenAt={seen?.at ?? null}
          action={{ id: latestAction.id, status: latestAction.status, body: latestAction.body, note: latestAction.note, approvedAt: latestAction.approvedAt.toISOString(), startedAt: latestAction.startedAt?.toISOString() ?? null, finishedAt: latestAction.finishedAt?.toISOString() ?? null }}
        />
      )}
      {buy && (
        <section className="border border-brand-ink/15 rounded bg-white p-3 text-sm space-y-2">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-xs uppercase tracking-wider text-brand-earth">Resale estimate · for you only</h2>
            {est && <span className="text-brand-ink/60">{when(est.latest.createdAt)}{est.earlier > 0 ? ` · ${est.earlier} earlier` : ""}</span>}
          </div>
          {est ? (
            (() => {
              const e = est.latest;
              const allIn = e.buyPrice == null ? null : e.buyPrice + e.shippingAssumed;
              const mid = (e.resaleLow + e.resaleHigh) / 2;
              return (
                <>
                  <p className="text-lg font-semibold">
                    {RECOMMENDATION_LABEL[e.recommendation]}
                    {e.recommendation === "counter" && e.buyPrice != null ? ` at $${e.buyPrice.toFixed(2)}` : ""}
                    {e.recommendation === "accept" && e.buyPrice != null ? ` ($${e.buyPrice.toFixed(2)})` : ""}
                  </p>
                  <dl className="grid grid-cols-[auto,1fr] gap-x-4 gap-y-1">
                    <dt className="text-brand-ink/60">Would resell for</dt>
                    <dd>${e.resaleLow.toFixed(0)} to ${e.resaleHigh.toFixed(0)} · {e.confidence} confidence</dd>
                    {allIn != null && (
                      <>
                        <dt className="text-brand-ink/60">You&apos;d pay</dt>
                        <dd>
                          ${allIn.toFixed(2)} all-in{e.shippingAssumed > 0 ? ` ($${e.buyPrice!.toFixed(2)} + about $${e.shippingAssumed.toFixed(2)} postage)` : ""}, {Math.round((allIn / mid) * 100)}% of the middle of that range
                        </dd>
                      </>
                    )}
                    <dt className="text-brand-ink/60">Your range</dt>
                    <dd>{e.minPct}% to {e.maxPct}%: ${((e.resaleLow * e.minPct) / 100).toFixed(0)} to ${((e.resaleHigh * e.maxPct) / 100).toFixed(0)} all-in</dd>
                  </dl>
                  <p className="whitespace-pre-wrap break-words text-brand-ink/85">{e.summary}</p>
                  {e.breakdown.length > 0 && (
                    <table className="w-full text-left">
                      <thead className="text-brand-ink/60">
                        <tr><th className="font-normal py-1 pr-2">What</th><th className="font-normal py-1 pr-2">Count</th><th className="font-normal py-1">Resale</th></tr>
                      </thead>
                      <tbody className="divide-y divide-brand-ink/10 border-t border-brand-ink/10">
                        {e.breakdown.map((b, i) => (
                          <tr key={i}>
                            <td className="py-1 pr-2">{b.what}{b.note && <span className="block text-brand-ink/60">{b.note}</span>}</td>
                            <td className="py-1 pr-2 align-top">{b.count ?? ""}</td>
                            <td className="py-1 align-top whitespace-nowrap">${b.low.toFixed(0)}–${b.high.toFixed(0)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                  <p className="text-xs text-brand-ink/60">Written by {e.createdBy ?? "Claude"} from the photos. A guide, not an offer: the seller never sees it, and you decide what to offer.</p>
                </>
              );
            })()
          ) : (
            <p className="text-brand-ink/60">None yet. In Claude, with the FIA connector on, ask: &ldquo;Estimate the We buy submission from {buy.name}.&rdquo;</p>
          )}
        </section>
      )}
      {deal && (
        <DealPanel
          key={[deal.stage, deal.offerAmount, deal.agreedAmount, deal.shippingPayer, deal.shippingCost, deal.trackingNumber, deal.carrier, deal.meetAt, deal.movingDay, deal.receivedDay, deal.note, deal.payments.length].join("|")}
          deal={deal}
          trackUrl={deal.trackingNumber ? trackingUrl(deal.trackingNumber, deal.carrier) : null}
        />
      )}
      {buy && <BuyReply id={c.id} to={buy.email} from={BUY_ADDRESS[buy.site]} draft={c.draftText ?? ""} draftBy={c.draftBy} />}
      {c.venue !== "ebay" && !buy && <CopyAndOpen id={c.id} draft={c.draftText ?? ""} draftBy={c.draftBy} url={isSiteMail ? mailHref : c.openUrl && /^https:\/\//.test(c.openUrl) ? c.openUrl : null} venue={isSiteMail ? "your email" : venueName(c.venue)} deskLimit={canQueue ? replyLimit(c.venue) : 0} />}
      <CaseControls id={c.id} state={c.state} canReply={isBuyerThread} max={REPLY_MAX} draft={c.draftText ?? ""} draftBy={c.draftBy} />
      <TodoControls id={c.id} todoUrl={TODO_URL} suggested={todoTitle({ id: c.id, venue: c.venue, kind: c.kind, buyer: c.buyerUsername, title: listing?.title ?? c.title })} />
      {JUNK_KINDS.has(c.kind) && <JunkControls id={c.id} junk={junk} />}
    </div>
  );
}
