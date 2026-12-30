// Run: npx tsx --test lib/fulfillment/refunds-core.test.mts
import test from "node:test";
import assert from "node:assert/strict";
import { buyerKey, calcRefund, cleanDay, dayLabel, parseCost, refundHints, shipsWith, splitRefund, type RefundOrder, type SavedRefund } from "./refunds-core";

const o = (id: string, extra: Partial<RefundOrder> = {}): RefundOrder => ({
  id, venue: "ebay", ref: `00-${id}`, buyerUsername: "sample_buyer", buyerName: "Sample Buyer", status: "to_pick",
  soldAt: "2026-12-30T03:00:00Z", shippedAt: null, shippingPaid: 5, combined: 0, title: "Item", address: null, ...extra,
});

test("the refund is what was paid less the postage, to the cent", () => {
  const paid = [6.01, 5.77, 6.01, 6.01, 6.32, 1.25, 6.32, 6.32];
  assert.deepEqual(calcRefund(paid, 11.3), { paid: 44.01, refund: 32.71, unknown: 0 });
  assert.equal(calcRefund(paid, null).refund, null);
});

test("postage at or above what was paid refunds nothing; unknown shipping is counted, not guessed", () => {
  assert.equal(calcRefund([5, 5], 10).refund, 0);
  assert.equal(calcRefund([5, 5], 12).refund, 0);
  assert.deepEqual(calcRefund([5, null], 2), { paid: 5, refund: 3, unknown: 1 });
});

test("a refund is split by the shipping each order paid, to the cent", () => {
  const paid = [6.01, 5.77, 6.01, 6.01, 6.32, 1.25, 6.32, 6.32];
  for (const refund of [32.71, 44.01, 0.01, 10]) {
    const shares = Array.from(splitRefund(paid.map((p, i) => ({ id: String(i), paid: p })), refund).values());
    assert.equal(shares.reduce((a, s) => a + Math.round(s * 100), 0), Math.round(refund * 100));
    shares.forEach((s, i) => assert.ok(s >= 0 && s <= paid[i], `${s} of ${paid[i]}`));
  }
  assert.deepEqual(Array.from(splitRefund([{ id: "a", paid: 5 }, { id: "b", paid: null }], 3)), [["a", 3], ["b", 0]]);
});

test("typed amounts", () => {
  assert.equal(parseCost("$12.40"), 12.4);
  assert.equal(parseCost("7"), 7);
  assert.equal(parseCost(".85"), 0.85);
  assert.equal(parseCost("0"), 0);
  for (const bad of ["", "abc", "-3", "1.234", "5 + 6", null]) assert.equal(parseCost(bad), null);
});

test("open orders go together; an older shipped one from the same buyer doesn't", () => {
  const all = [o("a"), o("b", { status: "packed", buyerUsername: "Sample_Buyer" }), o("c", { status: "shipped", shippedAt: "2026-12-24T14:00:00Z" }), o("d", { buyerUsername: "someone_else" }), o("e", { venue: "hip" })];
  assert.deepEqual(shipsWith(all[0], all).map((x) => x.id), ["a", "b"]);
});

test("once shipped, orders marked shipped within a day still go together", () => {
  const s = (id: string, at: string) => o(id, { status: "shipped", shippedAt: at });
  const all = [s("a", "2026-12-30T14:00:00Z"), s("b", "2026-12-30T20:00:00Z"), s("c", "2026-12-24T14:00:00Z")];
  assert.deepEqual(shipsWith(all[0], all).map((x) => x.id), ["a", "b"]);
});

test("no known buyer, no group", () => {
  const all = [o("a", { buyerUsername: null, buyerName: null }), o("b", { buyerUsername: null, buyerName: null })];
  assert.equal(buyerKey(all[0]), null);
  assert.deepEqual(shipsWith(all[0], all).map((x) => x.id), ["a"]);
});

test("hints: groups only, combined packages count, saved refunds win", () => {
  const all = [o("a"), o("b"), o("x", { buyerUsername: "single" }), o("m", { buyerUsername: "merged", combined: 2, shippingPaid: 9 }), o("p", { buyerUsername: "free", shippingPaid: null }), o("q", { buyerUsername: "free", shippingPaid: null })];
  const h = refundHints(all.map((x) => x.id), all, []);
  assert.deepEqual(Object.keys(h).sort(), ["a", "b", "m"]);
  assert.deepEqual(h.a, { ids: ["a", "b"], orders: 2, paid: 10, saved: null });
  assert.equal(h.m.orders, 3);
  const saved: SavedRefund = { id: "r", venue: "ebay", buyer: "@sample_buyer", orderIds: ["a", "b"], orders: [{ id: "a", ref: null, title: "", paid: 5 }, { id: "b", ref: null, title: "", paid: 5 }], paid: 10, cost: 4, refund: 6, date: "2026-12-30" };
  // A new order after the refund isn't offered together with refunded ones.
  const later = [...all, o("n")];
  const h2 = refundHints(["a", "n"], later, [saved]);
  assert.deepEqual(h2.a.saved, { refund: 6, date: "2026-12-30" });
  assert.equal(h2.n, undefined);
});

test("days", () => {
  assert.equal(dayLabel("2026-12-30"), "Dec 30, 2026");
  assert.equal(cleanDay("2026-02-30"), null);
  assert.equal(cleanDay("2026-12-30"), "2026-12-30");
});
