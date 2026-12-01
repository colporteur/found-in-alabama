"use client";

// The deal on a We buy submission (WE-BUY-2): what Todd offered, what was
// agreed, shipping, tracking, dates and the payments he has made. Shown on
// the inbox case page. Saving here records things; it sends nothing.

import { useState } from "react";
import { useRouter } from "next/navigation";
import { PAY_LABEL, PAY_PREFS } from "@/lib/buying/core";
import { CLOSED_STAGES, OPEN_STAGES, SHIP_PAYERS, SHIP_PAYER_LABEL, STAGE_LABEL, balanceDueBy, centralDay, nextStep, overdue, owed, paymentPlan, type Stage } from "@/lib/buying/deal-core";
import type { Deal } from "@/lib/buying/deal";

const input = "border border-brand-ink/20 rounded px-2 py-1.5 text-sm bg-white w-full";
const btn = "text-sm px-3 py-1.5 rounded border border-brand-ink/20 hover:border-brand-ink/50 disabled:opacity-50";
const label = "block text-xs text-brand-ink/60 mb-0.5";
const nice = (day: string | null) => (day ? new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" }) : "");

export function DealPanel({ deal, trackUrl }: { deal: Deal; trackUrl: string | null }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [f, setF] = useState({
    offerAmount: deal.offerAmount ?? "",
    agreedAmount: deal.agreedAmount ?? "",
    shippingPayer: deal.shippingPayer ?? "",
    shippingCost: deal.shippingCost ?? "",
    trackingNumber: deal.trackingNumber ?? "",
    carrier: deal.carrier ?? "",
    meetAt: deal.meetAt ?? "",
    movingDay: deal.movingDay ?? "",
    receivedDay: deal.receivedDay ?? "",
    note: deal.note ?? "",
  });
  const today = centralDay();
  const [pay, setPay] = useState({ amount: "", method: deal.payPref ?? "", paidOn: today, note: "" });

  const paid = deal.payments.map((p) => p.amount);
  const plan = paymentPlan(deal.agreedAmount);
  const o = owed(deal.agreedAmount, paid);
  const step = nextStep({ stage: deal.stage, agreedAmount: deal.agreedAmount, shippingPayer: deal.shippingPayer, trackingNumber: deal.trackingNumber, movingDay: deal.movingDay, receivedDay: deal.receivedDay, payments: paid });
  const due = balanceDueBy(deal.receivedDay);
  const late = step.urgent && overdue(step.due, today);

  async function post(body: Record<string, unknown>, done: string): Promise<boolean> {
    setBusy(true);
    setNote(null);
    try {
      const res = await fetch("/api/admin/inbox/buying", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...body, id: deal.id }) });
      const j = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !j.ok) {
        setNote({ ok: false, text: j.error ?? "That didn't save." });
        return false;
      }
      setNote({ ok: true, text: done });
      router.refresh();
      return true;
    } catch {
      setNote({ ok: false, text: "Network problem. Reload before trying again, in case it did save." });
      return false;
    } finally {
      setBusy(false);
    }
  }

  /** Only the fields Todd changed are sent, so a stage is never moved by a field he didn't touch. */
  function changed(): Record<string, unknown> {
    const was: Record<string, string> = { offerAmount: deal.offerAmount ?? "", agreedAmount: deal.agreedAmount ?? "", shippingPayer: deal.shippingPayer ?? "", shippingCost: deal.shippingCost ?? "", trackingNumber: deal.trackingNumber ?? "", carrier: deal.carrier ?? "", meetAt: deal.meetAt ?? "", movingDay: deal.movingDay ?? "", receivedDay: deal.receivedDay ?? "", note: deal.note ?? "" };
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(f)) if (v.trim() !== was[k]) out[k] = v.trim();
    return out;
  }
  const dirty = Object.keys(changed()).length > 0;
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF((p) => ({ ...p, [k]: e.target.value }));
  const shipped = f.shippingPayer !== "none";

  return (
    <section className="border border-brand-ink/15 rounded bg-white p-3 text-sm space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-xs uppercase tracking-wider text-brand-earth">The deal</h2>
        <label className="flex items-center gap-2">
          <span className="text-brand-ink/60">Stage</span>
          <select value={deal.stage} disabled={busy} onChange={(e) => post({ action: "deal", stage: e.target.value as Stage }, "Stage changed.")} className="border border-brand-ink/20 rounded px-2 py-1 bg-white">
            {[...OPEN_STAGES, ...CLOSED_STAGES].map((s) => (
              <option key={s} value={s}>{STAGE_LABEL[s]}</option>
            ))}
          </select>
        </label>
      </div>

      <p className={`rounded px-3 py-2 ${late ? "bg-red-50 text-red-800 border border-red-700/40" : step.urgent ? "bg-brand-yellow/30" : "bg-brand-ink/5"}`}>
        <span className="font-medium">Next: </span>
        {step.text}
        {step.due && deal.stage === "received" && <span> Due by {nice(step.due)}{late ? " (past due)" : ""}.</span>}
      </p>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div>
          <label className={label} htmlFor="deal-offer">Your offer ($)</label>
          <input id="deal-offer" inputMode="decimal" value={f.offerAmount} onChange={set("offerAmount")} className={input} />
        </div>
        <div>
          <label className={label} htmlFor="deal-agreed">Agreed price ($)</label>
          <input id="deal-agreed" inputMode="decimal" value={f.agreedAmount} onChange={set("agreedAmount")} className={input} />
        </div>
        <div className="col-span-2">
          <label className={label} htmlFor="deal-payer">Shipping</label>
          <select id="deal-payer" value={f.shippingPayer} onChange={set("shippingPayer")} className={input}>
            <option value="">Not settled yet</option>
            {SHIP_PAYERS.map((p) => (
              <option key={p} value={p}>{SHIP_PAYER_LABEL[p]}</option>
            ))}
          </select>
        </div>
        {shipped ? (
          <>
            <div className="col-span-2">
              <label className={label} htmlFor="deal-tracking">Tracking number</label>
              <input id="deal-tracking" value={f.trackingNumber} onChange={set("trackingNumber")} className={input} />
              {trackUrl && deal.trackingNumber && <a href={trackUrl} target="_blank" rel="noreferrer" className="text-xs underline">Track it</a>}
            </div>
            <div>
              <label className={label} htmlFor="deal-carrier">Carrier</label>
              <input id="deal-carrier" value={f.carrier} onChange={set("carrier")} placeholder="USPS" className={input} />
            </div>
            <div>
              <label className={label} htmlFor="deal-shipcost">Label cost ($)</label>
              <input id="deal-shipcost" inputMode="decimal" value={f.shippingCost} onChange={set("shippingCost")} className={input} />
            </div>
            <div className="col-span-2">
              <label className={label} htmlFor="deal-moving">Tracking first showed it moving</label>
              <input id="deal-moving" type="date" max={today} value={f.movingDay} onChange={set("movingDay")} className={input} />
            </div>
          </>
        ) : (
          <div className="col-span-2 md:col-span-4">
            <label className={label} htmlFor="deal-meet">Pickup or meet-up: when and where</label>
            <input id="deal-meet" value={f.meetAt} onChange={set("meetAt")} placeholder="Sat Dec 12, 10am, their house in Ashland" className={input} />
          </div>
        )}
        <div className="col-span-2">
          <label className={label} htmlFor="deal-received">{shipped ? "Delivered" : "Collected"}</label>
          <input id="deal-received" type="date" max={today} value={f.receivedDay} onChange={set("receivedDay")} className={input} />
        </div>
        <div className="col-span-2 md:col-span-4">
          <label className={label} htmlFor="deal-note">Notes to yourself</label>
          <textarea id="deal-note" rows={2} value={f.note} onChange={set("note")} className={input} />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" disabled={busy || !dirty} onClick={() => post({ action: "deal", ...changed() }, "Saved.")} className="text-sm px-3 py-1.5 rounded bg-brand-ink text-white disabled:opacity-50">
          {busy ? "Saving…" : "Save"}
        </button>
        {note && <span className={note.ok ? "text-brand-ink/60" : "text-red-700"}>{note.text}</span>}
        <span className="text-xs text-brand-ink/60">Saving records what you did. It sends nothing to the seller.</span>
      </div>

      <div className="border-t border-brand-ink/10 pt-3 space-y-2">
        <h3 className="text-xs uppercase tracking-wider text-brand-earth">Payments</h3>
        {plan ? (
          <p className="text-brand-ink/80">
            Of ${deal.agreedAmount}: ${plan.first} when tracking shows it moving, ${plan.balance} after delivery and inspection{due ? ` (by ${nice(due)})` : ""}.
            {o && <span className="font-medium"> Paid ${o.paid}; ${o.remaining} to go.</span>}
          </p>
        ) : (
          <p className="text-brand-ink/60">Record the agreed price and the two payments are worked out here.</p>
        )}
        {deal.payments.length > 0 && (
          <ul className="divide-y divide-brand-ink/10 border border-brand-ink/10 rounded">
            {deal.payments.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 px-2 py-1.5">
                <span>
                  <span className="font-medium">${p.amount}</span> · {nice(p.paidOn)}{p.method ? ` · ${PAY_LABEL[p.method]}` : ""}{p.note ? ` · ${p.note}` : ""}
                </span>
                <button type="button" disabled={busy} onClick={() => post({ action: "remove_payment", paymentId: p.id }, "Payment removed.")} className="text-xs underline text-brand-ink/60 disabled:opacity-50">
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}
        {plan && o && !o.settled && (
          <div className="grid grid-cols-2 md:grid-cols-5 gap-2 items-end">
            <div>
              <label className={label} htmlFor="pay-amount">Amount paid ($)</label>
              <input id="pay-amount" inputMode="decimal" value={pay.amount} onChange={(e) => setPay((p) => ({ ...p, amount: e.target.value }))} className={input} />
            </div>
            <div>
              <label className={label} htmlFor="pay-method">By</label>
              <select id="pay-method" value={pay.method} onChange={(e) => setPay((p) => ({ ...p, method: e.target.value }))} className={input}>
                <option value="">—</option>
                {PAY_PREFS.map((m) => (
                  <option key={m} value={m}>{PAY_LABEL[m]}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={label} htmlFor="pay-on">On</label>
              <input id="pay-on" type="date" max={today} value={pay.paidOn} onChange={(e) => setPay((p) => ({ ...p, paidOn: e.target.value }))} className={input} />
            </div>
            <div>
              <label className={label} htmlFor="pay-note">Note</label>
              <input id="pay-note" value={pay.note} onChange={(e) => setPay((p) => ({ ...p, note: e.target.value }))} placeholder="check #, etc." className={input} />
            </div>
            <button
              type="button"
              disabled={busy || !pay.amount.trim()}
              onClick={async () => {
                if (await post({ action: "payment", ...pay }, "Payment recorded.")) setPay((p) => ({ ...p, amount: "", note: "" }));
              }}
              className={btn}
            >
              Record payment
            </button>
            <div className="col-span-2 md:col-span-5 flex flex-wrap gap-2 text-xs">
              <span className="text-brand-ink/60">Fill in:</span>
              {Number(o.paid) === 0 && (
                <button type="button" onClick={() => setPay((p) => ({ ...p, amount: plan.first }))} className="underline">first third ${plan.first}</button>
              )}
              <button type="button" onClick={() => setPay((p) => ({ ...p, amount: o.remaining }))} className="underline">all that&apos;s left ${o.remaining}</button>
            </div>
          </div>
        )}
        <p className="text-xs text-brand-ink/60">This is a record of payments you made yourself in PayPal, Venmo or by check. Nothing is paid from here.</p>
      </div>
    </section>
  );
}
