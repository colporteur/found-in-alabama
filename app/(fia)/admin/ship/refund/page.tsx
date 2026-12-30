// /admin/ship/refund?ids=<package id>,… — shipping paid on one buyer's
// orders, less what the package cost to send, is what to refund. Keeps a
// record and prints a 4 × 6 label for the box (the invoice stock and
// printer setup). Without ids: every refund on file.
// Nothing is refunded from here; Todd does that on the marketplace.

import Link from "next/link";
import { dayLabel, refundHref } from "@/lib/fulfillment/refunds-core";
import { buyerLabel, buyerOrders, recentRefunds, refundsFor, refundsReady } from "@/lib/fulfillment/refunds";
import { RefundTool } from "./RefundTool";

export const dynamic = "force-dynamic";

const VENUE: Record<string, string> = {
  ebay: "eBay",
  mercari: "Mercari",
  poshmark: "Poshmark",
  depop: "Depop",
  whatnot: "Whatnot",
  hip: "HipPostcard",
  tes: "The Ephemeral State",
  fia: "Found in Alabama",
  rnr: "Revelry & Reverence",
};
const usd = (n: number) => `$${n.toFixed(2)}`;

export default async function ShippingRefundPage({ searchParams }: { searchParams: { ids?: string } }) {
  if (!(await refundsReady())) {
    return (
      <section className="container-content py-12 max-w-3xl">
        <h1 className="font-marker text-4xl mb-4">Shipping refunds</h1>
        <p className="text-brand-ink/80">
          The shipping refunds table doesn&apos;t exist yet. Run the migration (<code>npm run db:migrate</code>).
        </p>
      </section>
    );
  }

  const ids = (searchParams.ids ?? "").split(",").filter(Boolean);
  if (ids.length) {
    const all = await buyerOrders(ids);
    const picked = all.filter((o) => ids.includes(o.id));
    const saved = await refundsFor(all.map((o) => o.id));
    const mine = saved.find((r) => r.orderIds.some((id) => ids.includes(id))) ?? null;
    const first = picked[0];
    if (first) {
      // Orders already in another refund can't be counted again.
      const taken = new Set(saved.filter((r) => r.id !== mine?.id).flatMap((r) => r.orderIds));
      return (
        <RefundTool
          key={mine?.id ?? ids.join()}
          orders={all.filter((o) => !taken.has(o.id) && o.venue === first.venue)}
          picked={mine?.orderIds ?? picked.map((o) => o.id)}
          saved={mine}
          venue={VENUE[first.venue] ?? first.venue}
          venueKey={first.venue}
          buyer={buyerLabel(first.venue, first.buyerUsername, first.buyerName)}
          today={new Date().toLocaleDateString("en-CA", { timeZone: "America/Chicago" })}
        />
      );
    }
  }

  const list = await recentRefunds();
  return (
    <section className="container-content py-12">
      <p className="text-xs uppercase tracking-wider text-brand-earth mb-3">Fulfillment</p>
      <h1 className="font-marker text-4xl md:text-5xl mb-2">Shipping refunds</h1>
      <p className="text-sm text-brand-ink/60 mb-6">
        {ids.length > 0 && "Those orders weren't found. "}
        To start one, open <Link href="/admin/ship" className="underline">To ship</Link> and click “Shipping refund” on a buyer with more
        than one order. This is your record; the money is sent on the marketplace.
      </p>
      {!list.length ? (
        <p className="text-brand-ink/60">None on file yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-brand-ink/60 border-b">
                <th className="py-2">Date</th>
                <th className="py-2">Buyer</th>
                <th className="py-2 text-right">Orders</th>
                <th className="py-2 text-right">Shipping paid</th>
                <th className="py-2 text-right">Your cost</th>
                <th className="py-2 text-right">Refund</th>
                <th className="py-2 pl-4"></th>
              </tr>
            </thead>
            <tbody>
              {list.map((r) => (
                <tr key={r.id} className="border-b">
                  <td className="py-2 whitespace-nowrap">{dayLabel(r.date)}</td>
                  <td className="py-2">
                    {r.buyer} <span className="text-brand-ink/50">· {VENUE[r.venue] ?? r.venue}</span>
                  </td>
                  <td className="py-2 text-right">{r.orders.length}</td>
                  <td className="py-2 text-right tabular-nums">{usd(r.paid)}</td>
                  <td className="py-2 text-right tabular-nums">{usd(r.cost)}</td>
                  <td className="py-2 text-right tabular-nums font-semibold">{usd(r.refund)}</td>
                  <td className="py-2 pl-4">
                    <Link href={refundHref(r.orderIds)} className="underline">Open or reprint</Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
