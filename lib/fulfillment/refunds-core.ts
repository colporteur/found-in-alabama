// Shipping refunds for orders that ship together (pure; refunds-core.test.mts).
// A buyer who places several orders pays shipping on each; when they go out
// in one package Todd gives back what he didn't spend on postage.

export type RefundOrder = {
  id: string;
  venue: string;
  /** The marketplace's order number. */
  ref: string | null;
  buyerUsername: string | null;
  buyerName: string | null;
  /** to_pick | packed | shipped | … */
  status: string;
  soldAt: string | null;
  shippedAt: string | null;
  /** Includes the orders combined into this package. Null = not on file. */
  shippingPaid: number | null;
  /** Orders folded into this one with "Combine selected". */
  combined: number;
  title: string;
  /** Mailing address in one line, to catch orders going to two places. */
  address: string | null;
};

export type SavedRefund = {
  id: string;
  venue: string;
  buyer: string | null;
  orderIds: string[];
  orders: Array<{ id: string; ref: string | null; title: string; paid: number | null }>;
  paid: number;
  cost: number;
  refund: number;
  /** YYYY-MM-DD */
  date: string;
};

/** What a row on the Ship page or the invoice screen needs. */
export type RefundHint = { ids: string[]; orders: number; paid: number; saved: { refund: number; date: string } | null };

const cents = (n: number) => Math.round(n * 100);

export function calcRefund(paid: Array<number | null>, cost: number | null): { paid: number; refund: number | null; unknown: number } {
  const total = paid.reduce<number>((a, p) => a + cents(p ?? 0), 0);
  return {
    paid: total / 100,
    refund: cost == null ? null : Math.max(0, total - cents(cost)) / 100,
    unknown: paid.filter((p) => p == null).length,
  };
}

/** Each order's share of a refund, by the shipping it paid; the shares add up
 *  to the refund exactly. The books count one package's refund per order. */
export function splitRefund(orders: Array<{ id: string; paid: number | null }>, refund: number): Map<string, number> {
  const total = orders.reduce((a, o) => a + cents(o.paid ?? 0), 0);
  const out = new Map<string, number>();
  let paidSoFar = 0;
  let givenSoFar = 0;
  for (const o of orders) {
    // Rounding the running total, not each share, leaves no stray cent.
    paidSoFar += cents(o.paid ?? 0);
    const upTo = total > 0 ? Math.round((cents(refund) * paidSoFar) / total) : 0;
    out.set(o.id, (upTo - givenSoFar) / 100);
    givenSoFar = upTo;
  }
  return out;
}

/** "$12.40" → 12.4; anything that isn't a plain amount → null. */
export function parseCost(raw: unknown): number | null {
  const s = String(raw ?? "").trim().replace(/^\$\s*/, "");
  if (!/^(?:\d{1,5}(?:\.\d{0,2})?|\.\d{1,2})$/.test(s)) return null;
  return cents(Number(s)) / 100;
}

/** Same marketplace, same buyer. Null when FIA doesn't know who bought it. */
export function buyerKey(o: Pick<RefundOrder, "venue" | "buyerUsername" | "buyerName">): string | null {
  const who = (o.buyerUsername || o.buyerName || "").trim().toLowerCase();
  return who ? `${o.venue}|${who}` : null;
}

const isOpen = (o: RefundOrder) => o.status === "to_pick" || o.status === "packed";
const DAY = 86_400_000;

/** The orders that look like one package with this one: every open order from
 *  the buyer, or, once shipped, those marked shipped within a day of it.
 *  (Buying the label on eBay marks an order shipped, often before Todd has
 *  worked out the refund.) */
export function shipsWith(o: RefundOrder, all: RefundOrder[]): RefundOrder[] {
  const key = buyerKey(o);
  if (!key) return [o];
  return all.filter((x) => {
    if (x.id === o.id) return true;
    if (buyerKey(x) !== key) return false;
    if (isOpen(o)) return isOpen(x);
    return (
      o.status === "shipped" && x.status === "shipped" && !!o.shippedAt && !!x.shippedAt &&
      Math.abs(new Date(x.shippedAt).getTime() - new Date(o.shippedAt).getTime()) <= DAY
    );
  });
}

/** Hints for the orders on screen that ship with others, or already have a refund on file. */
export function refundHints(ids: string[], all: RefundOrder[], saved: SavedRefund[]): Record<string, RefundHint> {
  const out: Record<string, RefundHint> = {};
  const byId = new Map(all.map((o) => [o.id, o]));
  for (const id of ids) {
    const s = saved.find((r) => r.orderIds.includes(id));
    if (s) {
      out[id] = { ids: s.orderIds, orders: s.orders.length, paid: s.paid, saved: { refund: s.refund, date: s.date } };
      continue;
    }
    const o = byId.get(id);
    if (!o) continue;
    const group = shipsWith(o, all).filter((x) => !saved.some((r) => r.orderIds.includes(x.id)));
    const n = group.reduce((a, x) => a + 1 + x.combined, 0);
    const { paid } = calcRefund(group.map((x) => x.shippingPaid), null);
    if (n > 1 && paid > 0) out[id] = { ids: group.map((x) => x.id), orders: n, paid, saved: null };
  }
  return out;
}

export const refundHref = (ids: string[]) => `/admin/ship/refund?ids=${ids.join(",")}`;

/** "2026-12-30" → "Dec 30, 2026", with no time-zone shift. */
export function dayLabel(ymd: string): string {
  return new Date(`${ymd}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", dateStyle: "medium" });
}

/** A real calendar day, or null. */
export function cleanDay(raw: unknown): string | null {
  const s = String(raw ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(`${s}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s ? s : null;
}
