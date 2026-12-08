// /admin/inbox/buying — the buying board (WE-BUY-2): every We buy submission
// by stage, what to do next on each, what has been paid and what is owed,
// plus the switch that opens and closes the forms (WE-BUY-1). Each card
// opens its inbox case, where the conversation and the deal are kept.

import Link from "next/link";
import { buyingReady, getBuySettings } from "@/lib/buying/offers";
import { BUY_ADDRESS, BUY_BRAND } from "@/lib/buying/core";
import { dealReady, listDeals, type Deal } from "@/lib/buying/deal";
import { CLOSED_STAGES, OPEN_STAGES, STAGE_LABEL, centralDay, nextStep, overdue, owed, type Stage } from "@/lib/buying/deal-core";
import { BuySwitch } from "./BuySwitch";
import { BuyRangeForm } from "./BuyRangeForm";
import { getBuyRange } from "@/lib/buying/estimate";

export const dynamic = "force-dynamic";
export const metadata = { title: "Buying" };

const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric" }) : "");
const nice = (d: string | null) => (d ? new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" }) : "");
const usd = (n: number) => `$${n.toFixed(2)}`;

function Card({ d, today }: { d: Deal; today: string }) {
  const paid = d.payments.map((p) => p.amount);
  const step = nextStep({ stage: d.stage, agreedAmount: d.agreedAmount, shippingPayer: d.shippingPayer, trackingNumber: d.trackingNumber, movingDay: d.movingDay, receivedDay: d.receivedDay, payments: paid });
  const o = owed(d.agreedAmount, paid);
  const late = step.urgent && overdue(step.due, today);
  const price = d.agreedAmount ? `Agreed $${d.agreedAmount}` : d.offerAmount ? `You offered $${d.offerAmount}` : d.askingPrice ? `Asking $${d.askingPrice}` : "Wants an offer";
  return (
    <li>
      <Link href={d.caseId ? `/admin/inbox/${d.caseId}` : "/admin/inbox?kind=buying"} className="flex gap-3 px-3 py-3 hover:bg-brand-ink/5">
        {d.thumbUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={d.thumbUrl} alt="" loading="lazy" className="h-14 w-14 rounded object-cover shrink-0 bg-brand-ink/5" />
        ) : (
          <span className="h-14 w-14 rounded shrink-0 bg-brand-ink/5" />
        )}
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline justify-between gap-3">
            <span className="font-medium truncate">
              {d.sellerName}
              <span className="ml-2 text-xs uppercase tracking-wide text-brand-earth">{BUY_BRAND[d.site].name}</span>
            </span>
            <span className="text-xs text-brand-ink/60 shrink-0">{day(d.submittedAt)}</span>
          </span>
          <span className="block">
            {price}
            {o && Number(o.paid) > 0 ? ` · paid $${o.paid}` : ""}
            {o && !o.settled && d.agreedAmount ? ` · $${o.remaining} to go` : ""}
            {d.place ? ` · ${d.place}` : ""}
          </span>
          <span className="block text-brand-ink/60 truncate">{d.description}</span>
          {OPEN_STAGES.includes(d.stage) && (
            <span className={`block mt-0.5 ${late ? "text-red-700 font-medium" : step.urgent ? "font-medium" : "text-brand-ink/60"}`}>
              {step.text}
              {step.due && d.stage === "received" ? ` Due by ${nice(step.due)}${late ? " (past due)" : ""}.` : ""}
            </span>
          )}
        </span>
      </Link>
    </li>
  );
}

export default async function BuyingPage() {
  if (!(await buyingReady())) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-8">
        <Link href="/admin/inbox" className="text-sm text-brand-ink/60 hover:underline">← Inbox</Link>
        <h1 className="font-display text-3xl mt-2 mb-3">Buying</h1>
        <p className="text-sm">The We buy table isn&apos;t in this database yet, so both forms show &ldquo;not buying at the moment&rdquo;. Run <code>npm run db:migrate</code>, then reload.</p>
      </div>
    );
  }
  const boardReady = await dealReady();
  const [settings, deals, range] = await Promise.all([getBuySettings(), listDeals(), getBuyRange()]);
  const today = centralDay();
  const by = (s: Stage) => deals.filter((d) => d.stage === s);
  const open = deals.filter((d) => OPEN_STAGES.includes(d.stage));
  // Money promised and not yet paid, and what has gone out this year.
  const committed = open.reduce((sum, d) => sum + Number(owed(d.agreedAmount, d.payments.map((p) => p.amount))?.remaining ?? 0), 0);
  const year = today.slice(0, 4);
  const paidThisYear = deals.reduce((sum, d) => sum + d.payments.filter((p) => p.paidOn.startsWith(year)).reduce((s, p) => s + Number(p.amount), 0), 0);
  const dueNow = open.filter((d) => nextStep({ stage: d.stage, agreedAmount: d.agreedAmount, shippingPayer: d.shippingPayer, trackingNumber: d.trackingNumber, movingDay: d.movingDay, receivedDay: d.receivedDay, payments: d.payments.map((p) => p.amount) }).urgent).length;

  return (
    <div className="max-w-3xl mx-auto px-4 py-8 space-y-6">
      <div>
        <Link href="/admin/inbox" className="text-sm text-brand-ink/60 hover:underline">← Inbox</Link>
        <h1 className="font-display text-3xl mt-2 mb-2">Buying</h1>
        <p className="text-sm text-brand-ink/70">
          People offering to sell to you through the We buy forms, by stage. Open one to read the conversation, reply, and record the offer, the agreed price, shipping and payments. Nothing is offered, accepted or paid from here.
        </p>
      </div>

      {!boardReady ? (
        <p className="border border-brand-yellow bg-brand-yellow/10 rounded p-3 text-sm">
          The board needs one more database step. Run <code>npm run db:migrate</code> (migration 0068), then reload. Submissions keep arriving in the inbox meanwhile.
        </p>
      ) : (
        <>
          <dl className="grid grid-cols-3 gap-3 text-sm">
            <div className="border border-brand-ink/15 rounded bg-white p-3">
              <dt className="text-brand-ink/60">Waiting on you</dt>
              <dd className="text-2xl font-semibold">{dueNow}</dd>
            </div>
            <div className="border border-brand-ink/15 rounded bg-white p-3">
              <dt className="text-brand-ink/60">Agreed, not yet paid</dt>
              <dd className="text-2xl font-semibold">{usd(committed)}</dd>
            </div>
            <div className="border border-brand-ink/15 rounded bg-white p-3">
              <dt className="text-brand-ink/60">Paid out in {year}</dt>
              <dd className="text-2xl font-semibold">{usd(paidThisYear)}</dd>
            </div>
          </dl>

          {open.length === 0 && <p className="text-sm text-brand-ink/60 py-6 text-center border border-brand-ink/10 rounded bg-white">Nothing is in play right now.</p>}
          {OPEN_STAGES.map((s) => {
            const list = by(s);
            if (!list.length) return null;
            return (
              <section key={s}>
                <h2 className="text-xs uppercase tracking-wider text-brand-earth mb-2">{STAGE_LABEL[s]} <span className="opacity-70">{list.length}</span></h2>
                <ul className="divide-y divide-brand-ink/10 border border-brand-ink/10 rounded bg-white text-sm">
                  {list.map((d) => <Card key={d.id} d={d} today={today} />)}
                </ul>
              </section>
            );
          })}

          {CLOSED_STAGES.some((s) => by(s).length > 0) && (
            <details>
              <summary className="text-sm cursor-pointer text-brand-ink/70">Finished in the last 120 days ({CLOSED_STAGES.reduce((n, s) => n + by(s).length, 0)})</summary>
              <div className="space-y-4 mt-3">
                {CLOSED_STAGES.map((s) => {
                  const list = by(s);
                  if (!list.length) return null;
                  return (
                    <section key={s}>
                      <h2 className="text-xs uppercase tracking-wider text-brand-earth mb-2">{STAGE_LABEL[s]} <span className="opacity-70">{list.length}</span></h2>
                      <ul className="divide-y divide-brand-ink/10 border border-brand-ink/10 rounded bg-white text-sm">
                        {list.map((d) => <Card key={d.id} d={d} today={today} />)}
                      </ul>
                    </section>
                  );
                })}
              </div>
            </details>
          )}
        </>
      )}

      <section className="space-y-2">
        <h2 className="text-xs uppercase tracking-wider text-brand-earth">What you pay</h2>
        <BuyRangeForm initial={range} />
      </section>

      <section className="space-y-2">
        <h2 className="text-xs uppercase tracking-wider text-brand-earth">Buying switch</h2>
        <BuySwitch initial={settings} />
        <p className="text-sm text-brand-ink/70">
          Replies to sellers go out from {BUY_ADDRESS.fia}, {BUY_ADDRESS.tes} and {BUY_ADDRESS.rnr}. Each needs to exist in{" "}
          <Link href="/admin/mail" className="underline">Admin → Mail</Link> as &ldquo;Site inbox + forward&rdquo;.
        </p>
      </section>
    </div>
  );
}
