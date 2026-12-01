// Run: npx tsx --test lib/comms/offer-rule.test.mts
import test from "node:test";
import assert from "node:assert/strict";
import { cleanOfferSettings, decideOffer, DEFAULT_OFFER_SETTINGS as S } from "./offer-rule";

const NOW = new Date("2026-11-30T18:00:00Z");
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86400_000);
const d = (amount: number, asking: number | null, original: number | null, age: number | null, s = S) => decideOffer({ amount, asking, original, listedAt: age == null ? null : daysAgo(age) }, s, NOW);

test("any age: within 10% of asking", () => {
  assert.equal(d(90, 100, 100, 3).verdict, "accept");
  assert.equal(d(90, 100, 100, 3).floor, 90);
  assert.equal(d(89.99, 100, 100, 3).verdict, "leave");
  assert.equal(d(89.99, 100, 100, null).verdict, "leave", "unknown age counts as new");
  assert.match(d(85, 100, 100, 3).reason, /below your automatic floor of \$90\.00/);
});

test("over 30 days, not on sale: 20% off the price", () => {
  assert.equal(d(80, 100, 100, 31).verdict, "accept");
  assert.equal(d(79.99, 100, 100, 31).verdict, "leave");
  assert.equal(d(80, 100, 100, 30).verdict, "leave", "exactly 30 days is not yet over 30");
  assert.equal(d(80, 100, null, 45).floor, 80, "no original given: asking is the original");
});

test("over 30 days, on sale: the lower of 20% off original and 5% below sale (Todd's examples)", () => {
  assert.equal(d(80, 90, 100, 60).floor, 80);
  assert.equal(d(80, 90, 100, 60).verdict, "accept");
  assert.equal(d(66.5, 70, 100, 60).floor, 66.5);
  assert.equal(d(66.5, 70, 100, 60).verdict, "accept");
  assert.equal(d(66.49, 70, 100, 60).verdict, "leave");
  assert.match(d(66.5, 70, 100, 60).reason, /5% below the \$70\.00 sale price/);
});

test("on sale but new: within 10% of the original price, never above today's sale price", () => {
  // $100 on sale at $95: 10% off the original is $90.
  assert.equal(d(90, 95, 100, 5).floor, 90);
  assert.equal(d(90, 95, 100, 5).verdict, "accept");
  // $100 on sale at $70: already past 10% off, so only the sale price itself.
  const r = d(66.5, 70, 100, 5);
  assert.equal(r.floor, 70);
  assert.equal(r.verdict, "leave");
  assert.equal(d(70, 70, 100, 5).verdict, "accept");
});

test("never decides without a price, and never under half of asking whatever the settings say", () => {
  assert.equal(d(50, null, null, 90).verdict, "leave");
  assert.equal(d(0, 100, 100, 90).verdict, "leave");
  // Settings pushed to their limits: 50% off original on an item already half off.
  const wild = cleanOfferSettings({ agedOffOriginalPct: 50, agedBelowSalePct: 50, nearAskingPct: 50 });
  const r = d(30, 50, 100, 90, wild); // floor = min(50, 25) = 25 = exactly half of asking
  assert.equal(r.floor, 25);
  assert.equal(r.verdict, "accept");
  const r2 = d(24, 40, 100, 90, wild); // floor = min(50, 20) = 20; half of asking is 20 → allowed, but 24 ≥ 20
  assert.equal(r2.verdict, "accept");
  const r3 = d(19, 30, 100, 90, wild); // floor = min(50, 15) = 15 = half; 19 ≥ 15
  assert.equal(r3.floor, 15);
});

test("settings are cleaned", () => {
  assert.deepEqual(cleanOfferSettings(null), S);
  assert.deepEqual(cleanOfferSettings({ mode: "watch", nearAskingPct: "12.5", agedDays: 45, agedOffOriginalPct: 99, agedBelowSalePct: -1 }), { mode: "watch", nearAskingPct: 12.5, agedDays: 45, agedOffOriginalPct: 20, agedBelowSalePct: 5 });
  assert.equal(cleanOfferSettings({ mode: "yolo" }).mode, "live");
});

test("a marketplace's own percent-off button meets the same percent in the rule", () => {
  // Whatnot's "-20%" on $37.87 offers $30.29; 20% off is $30.296.
  const r = decideOffer({ amount: 30.29, asking: 37.87, original: 37.87, listedAt: new Date("2026-01-01T00:00:00Z") }, S, new Date("2026-12-01T00:00:00Z"));
  assert.deepEqual([r.verdict, r.floor], ["accept", 30.29]);
  assert.equal(decideOffer({ amount: 30.28, asking: 37.87, original: 37.87, listedAt: new Date("2026-01-01T00:00:00Z") }, S, new Date("2026-12-01T00:00:00Z")).verdict, "leave");
});

