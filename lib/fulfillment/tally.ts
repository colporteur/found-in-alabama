// A ballpark of what the packages on a to-ship tab are worth: item prices,
// less the marketplace's cut. Shipping the buyer paid and sales tax are left
// out of the sales figure; item cost and postage are NOT taken off (the books
// at /admin/books do that). Pure; tested in tally.test.mts.
//
// The cut is the venue's real fee when FIA has it (eBay orders), otherwise the
// same estimate the books use (rates at /admin/books/settings).

import { estimateFee, type BooksSettings } from "../books/fees";

export type TallyOrder = {
  venue: string;
  shippingPaid: number | null;
  /** Website orders: what an invoice code took off the items. */
  discount: number | null;
  /** The venue's real fee for the order, when known. */
  venueFees?: number | null;
  lines: Array<{ quantity: number; price: number | null }>;
};

export type VenueTally = { venue: string; packages: number; sales: number; fees: number; net: number };

export type PickTally = {
  packages: number;
  items: number;
  /** Item prices (after any invoice code), no shipping, no tax. */
  sales: number;
  fees: number;
  net: number;
  /** Packages whose fee is an estimate. */
  estimated: number;
  /** Lines with no price on record (counted as $0). */
  unpriced: number;
  byVenue: VenueTally[];
};

const r2 = (n: number) => Math.round(n * 100) / 100;

export function pickTally(orders: TallyOrder[], s: BooksSettings): PickTally {
  const venues = new Map<string, VenueTally>();
  let items = 0;
  let estimated = 0;
  let unpriced = 0;
  for (const o of orders) {
    let gross = 0;
    for (const l of o.lines) {
      items += l.quantity;
      if (l.price == null) unpriced++;
      else gross += l.price * l.quantity;
    }
    const sale = r2(Math.max(0, gross - (o.discount ?? 0)));
    let fee: number;
    if (o.venueFees != null) fee = r2(o.venueFees);
    else {
      // Venues charge their percent on shipping the buyer paid too.
      fee = estimateFee(o.venue, sale + (o.shippingPaid ?? 0), s);
      if (sale > 0) estimated++;
    }
    const v = venues.get(o.venue) ?? { venue: o.venue, packages: 0, sales: 0, fees: 0, net: 0 };
    v.packages++;
    v.sales = r2(v.sales + sale);
    v.fees = r2(v.fees + fee);
    v.net = r2(v.sales - v.fees);
    venues.set(o.venue, v);
  }
  const byVenue = Array.from(venues.values()).sort((a, b) => b.sales - a.sales);
  const sales = r2(byVenue.reduce((a, v) => a + v.sales, 0));
  const fees = r2(byVenue.reduce((a, v) => a + v.fees, 0));
  return { packages: orders.length, items, sales, fees, net: r2(sales - fees), estimated, unpriced, byVenue };
}
