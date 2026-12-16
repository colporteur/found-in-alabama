// Run: npx tsx --test lib/fulfillment/tally.test.mts
import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_BOOKS_SETTINGS as S } from "../books/fees";
import { pickTally } from "./tally";

const o = (venue: string, prices: Array<number | null>, extra: Partial<{ shippingPaid: number; discount: number; venueFees: number }> = {}) => ({
  venue,
  shippingPaid: extra.shippingPaid ?? null,
  discount: extra.discount ?? null,
  venueFees: extra.venueFees ?? null,
  lines: prices.map((price) => ({ quantity: 1, price })),
});

test("sales are item prices only; the real fee wins over the estimate", () => {
  // eBay: $20 item, $5 shipping, real fee $3.41 → sales 20, not 25
  const t = pickTally([o("ebay", [20], { shippingPaid: 5, venueFees: 3.41 })], S);
  assert.equal(t.sales, 20);
  assert.equal(t.fees, 3.41);
  assert.equal(t.net, 16.59);
  assert.equal(t.estimated, 0);
});

test("estimated fees, per venue, and the totals add up", () => {
  const t = pickTally(
    [
      o("poshmark", [12]), // flat 2.95
      o("poshmark", [20]), // 20% = 4
      o("mercari", [10, 5]), // 10% of 15 + 0.50 = 2
      o("ebay", [10]), // 13.6% + 0.40 = 1.76
    ],
    S
  );
  assert.equal(t.packages, 4);
  assert.equal(t.items, 5);
  assert.equal(t.sales, 57);
  assert.equal(t.fees, 10.71);
  assert.equal(t.net, 46.29);
  assert.equal(t.estimated, 4);
  assert.deepEqual(t.byVenue.map((v) => v.venue), ["poshmark", "mercari", "ebay"]);
  assert.equal(t.byVenue[0].net, 25.05);
});

test("website order: invoice code comes off, fee counts the shipping charged", () => {
  // $30 of items, $5 off, $6 shipping → sales 25; fee 2.9% of 31 + 0.30 = 1.20
  const t = pickTally([o("tes", [30], { discount: 5, shippingPaid: 6 })], S);
  assert.equal(t.sales, 25);
  assert.equal(t.fees, 1.2);
  assert.equal(t.net, 23.8);
});

test("a line with no price counts as zero and is reported", () => {
  const t = pickTally([o("depop", [null]), o("depop", [8, null])], S);
  assert.equal(t.unpriced, 2);
  assert.equal(t.sales, 8);
  assert.equal(t.estimated, 1);
  assert.equal(pickTally([], S).net, 0);
});
