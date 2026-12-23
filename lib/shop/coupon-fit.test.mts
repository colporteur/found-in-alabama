// Run: npx tsx --test lib/shop/coupon-fit.test.mts
import test from "node:test";
import assert from "node:assert/strict";
import { planCouponLayout, planInvoiceExtras, planForced, ROOM_STEPS } from "./coupon-fit";

// 5.7in × 96. Heights include each box's top margin; the slack is 4px.
// bodyPx includes the 24px thank-you footer, which never prints with a code,
// so a box is fitted after bodyPx - 24.
const base = {
  labelPx: 547,
  footerPx: 24,
  qrPx: 150,
  qrStockPx: 30,
  plainPx: 126,
  plainStockPx: 17,
  snugSavesPx: 16,
  smallPx: 66,
};
const F = 24;
const plan = (noFooterPx: number, over: Partial<typeof base> = {}) => planCouponLayout({ ...base, ...over, bodyPx: noFooterPx + F });
const none = { box: "none", stock: false, snug: false, footer: true };

test("roomy label keeps the QR box and the stock line; the footer is gone", () => {
  assert.deepEqual(plan(300), { box: "qr", stock: true, snug: false, footer: false });
});

test("the footer's room counts toward the box", () => {
  // 363 + 180 + 4 fits only because the footer isn't printed
  assert.deepEqual(plan(363), { box: "qr", stock: true, snug: false, footer: false });
});

test("the stock line goes before the QR code does", () => {
  assert.deepEqual(plan(380), { box: "qr", stock: false, snug: false, footer: false });
});

test("no room for the QR box: same box without the QR code, stock line kept", () => {
  assert.deepEqual(plan(395), { box: "plain", stock: true, snug: false, footer: false });
});

test("tighter spacing comes before losing the stock line", () => {
  assert.deepEqual(plan(410), { box: "plain", stock: true, snug: true, footer: false });
  assert.deepEqual(plan(420), { box: "plain", stock: false, snug: true, footer: false });
});

test("then the small box, then no code and the footer comes back", () => {
  assert.deepEqual(plan(450), { box: "small", stock: false, snug: false, footer: false });
  assert.deepEqual(plan(477), { box: "small", stock: false, snug: false, footer: false });
  assert.deepEqual(plan(480), none);
});

test("no QR code set up: the plain box is the first choice", () => {
  assert.deepEqual(plan(300, { qrPx: 0, qrStockPx: 0 }), { box: "plain", stock: true, snug: false, footer: false });
});

test("no stock line: normal spacing first, then tight", () => {
  assert.deepEqual(plan(410, { qrStockPx: 0, plainStockPx: 0 }), { box: "plain", stock: false, snug: false, footer: false });
  assert.deepEqual(plan(425, { qrStockPx: 0, plainStockPx: 0 }), { box: "plain", stock: false, snug: true, footer: false });
});

test("a long invoice only counts the room on its last label", () => {
  assert.deepEqual(plan(547 + 300), { box: "qr", stock: true, snug: false, footer: false });
  assert.deepEqual(plan(547 * 2), none);
});

const extras = (noFooterPx: number, over: Partial<typeof base> = {}) => planInvoiceExtras({ ...base, ...over, bodyPx: noFooterPx + F, weBuyPx: 20 });

test("We buy line: prints when it fits after the box, and never changes the box", () => {
  assert.deepEqual(extras(300), { box: "qr", stock: true, snug: false, footer: false, weBuy: true, story: false });
  // 350 + 180 + 4 fits, but not with 20 more: same box, no line
  assert.deepEqual(extras(350), { box: "qr", stock: true, snug: false, footer: false, weBuy: false, story: false });
  assert.deepEqual(extras(450), { box: "small", stock: false, snug: false, footer: false, weBuy: true, story: false });
});

test("We buy line: still prints when there is no code, after the footer", () => {
  // 480 + 24 + 20 + 4 fits; 500 + 24 + 20 + 4 doesn't
  assert.deepEqual(extras(480), { ...none, weBuy: true, story: false });
  assert.deepEqual(extras(500), { ...none, weBuy: false, story: false });
  // an invoice with no code at all (venue switched off) keeps its footer
  const off = { qrPx: 0, qrStockPx: 0, plainPx: 0, plainStockPx: 0, smallPx: 0 };
  assert.deepEqual(extras(300, off), { ...none, weBuy: true, story: false });
  assert.equal(planInvoiceExtras({ ...base, bodyPx: 300, weBuyPx: 0 }).weBuy, false);
});

const forced = (noFooterPx: number, step = 0, over: Partial<typeof base> = {}) =>
  planForced({ ...base, ...over, bodyPx: noFooterPx + F, weBuyPx: 20 }, step);
const everything = { box: "qr", stock: true, snug: false, footer: false, weBuy: true, story: false };

test("make it fit: everything prints, shrinking a step at a time until it does", () => {
  assert.deepEqual(forced(300), { result: "fits", layout: everything });
  // 350 + 180 + 20 is the case where the We buy line is normally dropped
  assert.deepEqual(forced(350), { result: "tighter", layout: everything });
  assert.deepEqual(forced(340, 3), { result: "fits", layout: everything });
});

test("make it fit: with nothing left to shrink, the pieces get their own label", () => {
  assert.deepEqual(forced(500, ROOM_STEPS.length - 1), { result: "extra", layout: everything });
});

test("make it fit: an invoice with no code still gets its We buy line and keeps its footer", () => {
  const off = { qrPx: 0, qrStockPx: 0, plainPx: 0, plainStockPx: 0, smallPx: 0 };
  assert.deepEqual(forced(515, 0, off), { result: "tighter", layout: { box: "none", stock: false, snug: false, footer: true, weBuy: true, story: false } });
});

test("haul story line: last in line for room; making it all fit brings it back", () => {
  const m = (px: number) => ({ ...base, bodyPx: px + F, weBuyPx: 20, storyPx: 60 });
  assert.deepEqual([planInvoiceExtras(m(200)).weBuy, planInvoiceExtras(m(200)).story], [true, true]);
  assert.deepEqual([planInvoiceExtras(m(300)).weBuy, planInvoiceExtras(m(300)).story], [true, false]);
  assert.equal(planForced(m(300), 0).result, "tighter");
  assert.equal(planForced(m(300), 0).layout.story, true);
});
