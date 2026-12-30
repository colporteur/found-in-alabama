"use client";

// Tick the orders going in one package, type what the postage cost, and the
// difference is the refund. Saving keeps the record; the label prints on the
// same 4 × 6 stock as the invoices.

import { useState } from "react";
import Link from "next/link";
import { calcRefund, dayLabel, parseCost, type RefundOrder, type SavedRefund } from "@/lib/fulfillment/refunds-core";
import { SITES } from "@/lib/sites";
import { Brand, INVOICE_CSS } from "../invoices/InvoiceSheets";

const usd = (n: number) => `$${n.toFixed(2)}`;
const STATUS: Record<string, string> = { to_pick: "to pick", packed: "packed", shipped: "shipped" };

async function post(body: Record<string, unknown>) {
  const res = await fetch("/api/admin/ship", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const out = (await res.json().catch(() => ({}))) as { error?: string; refund?: SavedRefund };
  if (!res.ok) throw new Error(out.error ?? `HTTP ${res.status}`);
  return out;
}

const sameIds = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));

export function RefundTool({
  orders,
  picked,
  saved: savedAtFirst,
  venue,
  venueKey,
  buyer,
  today,
}: {
  /** The buyer's open and recently shipped orders. */
  orders: RefundOrder[];
  picked: string[];
  saved: SavedRefund | null;
  venue: string;
  venueKey: string;
  buyer: string | null;
  today: string;
}) {
  const [saved, setSaved] = useState(savedAtFirst);
  const [sel, setSel] = useState<string[]>(picked);
  const [cost, setCost] = useState(savedAtFirst ? savedAtFirst.cost.toFixed(2) : "");
  const [date, setDate] = useState(savedAtFirst?.date ?? today);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [armed, setArmed] = useState(false);

  const costN = parseCost(cost);
  // A saved refund whose orders have dropped off the list (older than 30
  // days) still reprints from its own copy.
  const unchanged = !!saved && costN === saved.cost && date === saved.date && sameIds(sel, saved.orderIds);
  const chosen = orders.filter((o) => sel.includes(o.id));
  const sum = calcRefund(chosen.map((o) => o.shippingPaid), costN);
  const paid = unchanged ? saved.paid : sum.paid;
  const refund = unchanged ? saved.refund : sum.refund;
  const lines = unchanged ? saved.orders : chosen.map((o) => ({ id: o.id, ref: o.ref, title: o.title, paid: o.shippingPaid }));
  const count = unchanged ? lines.length : chosen.reduce((n, o) => n + 1 + o.combined, 0);
  const addresses = new Set(chosen.flatMap((o) => (o.address ? [o.address.toLowerCase()] : [])));
  const ready = chosen.length > 0 && costN != null && !!refund && !!date;

  const toggle = (id: string) => {
    setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
    setMsg(null);
  };

  async function save(print: boolean) {
    setBusy(true);
    setMsg(null);
    setArmed(false);
    try {
      if (!unchanged) {
        const r = await post({ action: "refund_save", id: saved?.id ?? null, ids: sel, cost, date });
        if (!r.refund) throw new Error("No answer from the server.");
        setSaved(r.refund);
        setCost(r.refund.cost.toFixed(2));
        setSel(r.refund.orderIds);
        setMsg({ text: "Saved." });
      }
      // Let the saved figures reach the label before the print window opens.
      if (print) setTimeout(() => window.print(), 80);
    } catch (e) {
      setMsg({ text: `Not saved, so nothing was printed: ${(e as Error).message}`, bad: true });
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!saved) return;
    if (!armed) {
      setArmed(true);
      return;
    }
    setBusy(true);
    try {
      await post({ action: "refund_void", id: saved.id });
      setSaved(null);
      setArmed(false);
      setMsg({ text: "Record removed. If you already sent this refund, it is still sent." });
    } catch (e) {
      setMsg({ text: (e as Error).message, bad: true });
    } finally {
      setBusy(false);
    }
  }

  const through = venueKey === "tes" || venueKey === "fia" || venueKey === "rnr" ? "to your original payment method" : `through ${venue}`;

  return (
    <div className="inv-page">
      <style dangerouslySetInnerHTML={{ __html: INVOICE_CSS + CSS }} />
      <div className="no-print rf-panel">
        <div className="rf-top">
          <h1>
            Shipping refund · {buyer ?? "unknown buyer"} <span>on {venue}</span>
          </h1>
          <Link href="/admin/ship/refund">All refunds</Link>
        </div>
        <table>
          <thead>
            <tr>
              <th></th>
              <th>Order</th>
              <th>Item</th>
              <th>Status</th>
              <th className="rf-num">Shipping paid</th>
            </tr>
          </thead>
          <tbody>
            {orders.map((o) => (
              <tr key={o.id} className={sel.includes(o.id) ? "" : "rf-off"}>
                <td>
                  <input type="checkbox" checked={sel.includes(o.id)} onChange={() => toggle(o.id)} aria-label={`Include order ${o.ref ?? o.title}`} />
                </td>
                <td className="rf-ref">
                  {venueKey === "ebay" && o.ref ? (
                    <a href={`https://www.ebay.com/mesh/ord/details?orderid=${encodeURIComponent(o.ref)}`} target="_blank" rel="noopener noreferrer" title="Open the order on eBay">
                      {o.ref}
                    </a>
                  ) : (
                    o.ref ?? "—"
                  )}
                </td>
                <td>
                  {o.title}
                  {o.combined > 0 && <span className="rf-quiet"> (with {o.combined} combined order{o.combined === 1 ? "" : "s"})</span>}
                </td>
                <td>{STATUS[o.status] ?? o.status}</td>
                <td className="rf-num">{o.shippingPaid == null ? <span className="rf-bad">not on file</span> : usd(o.shippingPaid)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="rf-sum">
          <div>
            <span>Shipping paid ({count} order{count === 1 ? "" : "s"})</span>
            <b>{usd(paid)}</b>
          </div>
          <label>
            <span>Your actual shipping cost</span>
            <span className="rf-money">
              $<input value={cost} onChange={(e) => { setCost(e.target.value); setMsg(null); }} inputMode="decimal" placeholder="0.00" autoFocus={!savedAtFirst} />
            </span>
          </label>
          <div>
            <span>Refund</span>
            <b className="rf-big">{refund == null ? "—" : usd(refund)}</b>
          </div>
          <label>
            <span>Refund date</span>
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
        </div>

        {cost.trim() !== "" && costN == null && <p className="rf-bad">Type the cost as a plain amount, like 12.40.</p>}
        {costN != null && refund === 0 && chosen.length > 0 && <p className="rf-bad">Nothing to refund: the shipping cost at least what the buyer paid.</p>}
        {!unchanged && sum.unknown > 0 && <p className="rf-bad">{sum.unknown} ticked order{sum.unknown === 1 ? " has" : "s have"} no shipping amount on file and count{sum.unknown === 1 ? "s" : ""} as $0.</p>}
        {addresses.size > 1 && <p className="rf-bad">These orders have different mailing addresses. Check that they really go in one package.</p>}

        <div className="rf-actions">
          <button type="button" disabled={busy || !(unchanged || ready)} onClick={() => save(true)}>
            {busy ? "Saving…" : unchanged ? "Print label" : saved ? "Save changes and print label" : "Save and print label"}
          </button>
          {!unchanged && (
            <button type="button" className="rf-plain" disabled={busy || !ready} onClick={() => save(false)}>
              Save only
            </button>
          )}
          {saved && (
            <button type="button" className="rf-plain" disabled={busy} onClick={remove}>
              {armed ? "Click again to remove the record" : "Remove this record"}
            </button>
          )}
          {msg && <span className={msg.bad ? "rf-bad" : ""}>{msg.text}</span>}
        </div>
        <p className="rf-quiet">
          {unchanged ? `On file: ${usd(saved.refund)} on ${dayLabel(saved.date)}. ` : ""}
          This keeps the record and prints the label. Send the refund itself {venueKey === "ebay" ? "on eBay (click an order number above)" : `on ${venue}`}.
          Printer: the invoice Zebra · 4 × 6 in · scale 100% · headers and footers off.
        </p>
      </div>

      <div className="invoice rf-label">
        <div className={`inv-brands ${SITES.rnr.live && !["tes", "fia", "rnr"].includes(venueKey) ? "inv-brands-three" : "inv-brands-single"}`}>
          {venueKey === "tes" || venueKey === "fia" || venueKey === "rnr" ? (
            <Brand which={venueKey} />
          ) : (
            <>
              <Brand which="tes" />
              {SITES.rnr.live && <Brand which="rnr" />}
              <Brand which="fia" />
            </>
          )}
        </div>
        <p className="rf-head">Shipping refund</p>
        <div className="inv-saleline">
          <span>
            For <b>{buyer ?? "our customer"}</b> on <b>{venue}</b>
          </span>
          <span>{date ? dayLabel(date) : ""}</span>
        </div>
        <p className="rf-why">
          {count > 1 ? "Your orders shipped together in one package, so postage came to less than you paid." : "Postage on your order came to less than you paid."}{" "}
          We&apos;re refunding the difference.
        </p>
        {/* A long list goes to one line per order so the refund stays on the same label. */}
        <div className={`rf-lines ${lines.length > 6 ? "rf-lines-tight" : ""}`}>
          {lines.map((l) => (
            <div key={l.id} className="rf-line">
              <span className="rf-line-text">
                <span className="rf-line-title">{l.title}</span>
                {l.ref && <span className="rf-line-ref">Order {l.ref}</span>}
              </span>
              <span>{l.paid == null ? "" : usd(l.paid)}</span>
            </div>
          ))}
        </div>
        <div className="rf-totals">
          <div>
            <span>Shipping you paid</span>
            <span>{usd(paid)}</span>
          </div>
          <div>
            <span>Actual shipping cost</span>
            <span>{costN == null ? "$____" : `−${usd(costN)}`}</span>
          </div>
          <div className="rf-refund">
            <span>Your refund</span>
            <span>{refund == null ? "$____" : usd(refund)}</span>
          </div>
        </div>
        <p className="rf-foot">
          Refunded {through}
          {date ? ` on ${dayLabel(date)}` : ""}. Thank you for your order{count > 1 ? "s" : ""}!
        </p>
      </div>
    </div>
  );
}

const CSS = `
  .rf-panel { max-width: 860px; margin: 0 auto; padding: 14px 18px; background: #faf7f0; border-bottom: 3px solid #fcc419; font-size: 14px; }
  .rf-top { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; }
  .rf-top h1 { margin: 0; font-size: 18px; font-weight: 700; }
  .rf-top h1 span { font-weight: 400; color: #666; }
  .rf-panel a { text-decoration: underline; }
  .rf-panel p { margin: 8px 0 0; }
  .rf-panel table { width: 100%; margin-top: 10px; border-collapse: collapse; font-size: 13px; }
  .rf-panel th { text-align: left; font-weight: 500; color: #666; }
  .rf-panel th, .rf-panel td { padding: 5px 8px 5px 0; border-bottom: 1px solid #e2dac6; vertical-align: top; }
  .rf-panel .rf-num { text-align: right; padding-right: 0; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .rf-ref { white-space: nowrap; }
  .rf-off { color: #999; }
  .rf-quiet { color: #666; font-size: 12.5px; }
  .rf-bad { color: #b00020; }
  .rf-sum { display: flex; flex-wrap: wrap; gap: 12px 30px; align-items: flex-end; margin-top: 14px; }
  .rf-sum > * { display: flex; flex-direction: column; gap: 3px; }
  .rf-sum > * > span:first-child { font-size: 12px; color: #666; }
  .rf-sum b { font-size: 20px; line-height: 34px; font-variant-numeric: tabular-nums; }
  .rf-sum .rf-big { color: #1b6b2f; }
  .rf-sum input { height: 34px; padding: 0 8px; border: 1px solid #aaa; border-radius: 5px; background: #fff; font-size: 16px; }
  .rf-money input { width: 90px; margin-left: 4px; text-align: right; }
  .rf-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; margin-top: 14px; }
  .rf-actions button { padding: 8px 18px; border: 0; border-radius: 6px; background: #fcc419; font-weight: 600; cursor: pointer; }
  .rf-actions button.rf-plain { background: #fff; border: 1px solid #bbb; font-weight: 500; }
  .rf-actions button:disabled { opacity: .5; cursor: default; }
  .rf-label p { margin: 0; }
  .rf-head { padding-top: 9px; font-family: Arial, Helvetica, sans-serif; font-size: 21px; font-weight: 900; text-align: center; text-transform: uppercase; letter-spacing: .04em; }
  .rf-label .rf-why { margin-top: 8px; font-size: 12px; line-height: 1.35; }
  .rf-lines { margin-top: 7px; border-top: 1px solid #000; }
  .rf-line { display: flex; justify-content: space-between; align-items: center; gap: 10px; padding: 3px 0; border-bottom: 1px solid #000; font-size: 11.5px; font-weight: 600; break-inside: avoid; }
  .rf-line-text { flex: 1; min-width: 0; }
  .rf-line-title { display: block; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; line-height: 1.3; }
  .rf-line-ref { display: block; font-size: 9.5px; font-weight: 400; line-height: 1.2; }
  .rf-lines-tight .rf-line { padding: 1px 0; font-size: 11px; }
  .rf-lines-tight .rf-line-text { display: flex; flex-direction: row-reverse; justify-content: flex-end; align-items: baseline; gap: 7px; }
  .rf-lines-tight .rf-line-title { flex: 1; min-width: 0; }
  .rf-totals { margin-top: 7px; font-size: 12.5px; break-inside: avoid; }
  .rf-totals > div { display: flex; justify-content: space-between; padding: 2px 0; }
  .rf-totals .rf-refund { align-items: center; margin-top: 5px; padding: 5px 9px; border: 3px solid #000; border-radius: 6px; font-size: 21px; font-weight: 900; }
  .rf-label .rf-foot { margin-top: 8px; font-size: 11px; text-align: center; break-inside: avoid; break-before: avoid; }
`;
