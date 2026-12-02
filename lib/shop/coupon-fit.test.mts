// Run: npx tsx --test lib/shop/coupon-fit.test.mts
import test from "node:test";
import assert from "node:assert/strict";
import { planCouponLayout, planInvoiceExtras } from "./coupon-fit";

// 5.7in × 96. Heights include each box's top margin; the slack is 4px.
const base = {
  labelPx: 547,
  footerPx: 24,
  alabama: false,
  qrPx: 150,
  qrStockPx: 30,
  plainPx: 126,
  plainStockPx: 17,
  snugSavesPx: 16,
  smallPx: 66,
};
const plan = (bodyPx: number, over: Partial<typeof base> = {}) => planCouponLayout({ ...base, ...over, bodyPx });

test("roomy label keeps the QR box and the stock line", () => {
  assert.deepEqual(plan(300), { box: "qr", stock: true, snug: false, footer: true });
});

test("the stock line goes before the QR code does", () => {
  // 380 + 180 + 4 > 547, 380 + 150 + 4 fits
  assert.deepEqual(plan(380), { box: "qr", stock: false, snug: false, footer: true });
});

test("no room for the QR box: same box without the QR code, stock line kept", () => {
  // 395 + 150 + 4 > 547, 395 + 143 + 4 fits
  assert.deepEqual(plan(395), { box: "plain", stock: true, snug: false, footer: true });
});

test("tighter spacing comes before losing the stock line", () => {
  // 410 + 143 + 4 > 547, 410 + 127 + 4 fits
  assert.deepEqual(plan(410), { box: "plain", stock: true, snug: true, footer: true });
  // 420 + 127 + 4 > 547, 420 + 110 + 4 fits (stock line dropped, spacing tight)
  assert.deepEqual(plan(420), { box: "plain", stock: false, snug: true, footer: true });
});

test("then the small box, then no code", () => {
  assert.deepEqual(plan(450), { box: "small", stock: false, snug: false, footer: true });
  assert.deepEqual(plan(520), { box: "none", stock: false, snug: false, footer: true });
});

test("not Alabama: the footer goes only when nothing fits with it", () => {
  // 480 + 66 + 4 > 547, but 480 - 24 + 66 + 4 fits
  assert.deepEqual(plan(480), { box: "small", stock: false, snug: false, footer: false });
  // the small box fits with the footer: the footer stays
  assert.deepEqual(plan(470), { box: "small", stock: false, snug: false, footer: true });
});

test("Alabama: the footer goes before the box gets any smaller", () => {
  // QR box and stock line fit once the footer is gone: 380 - 24 + 180 + 4
  assert.deepEqual(plan(380, { alabama: true }), { box: "qr", stock: true, snug: false, footer: false });
  // same height, not Alabama: the footer stays and the stock line goes
  assert.deepEqual(plan(380), { box: "qr", stock: false, snug: false, footer: true });
  // QR box fits neither way; plain box with the stock line needs the footer gone
  assert.deepEqual(plan(420, { alabama: true }), { box: "plain", stock: true, snug: false, footer: false });
  // the footer stays when the same box fits with it
  assert.deepEqual(plan(300, { alabama: true }), { box: "qr", stock: true, snug: false, footer: true });
  // nothing fits: no code, footer back
  assert.deepEqual(plan(530, { alabama: true }), { box: "none", stock: false, snug: false, footer: true });
});

test("no QR code set up: the plain box is the first choice", () => {
  assert.deepEqual(plan(300, { qrPx: 0, qrStockPx: 0 }), { box: "plain", stock: true, snug: false, footer: true });
});

test("no stock line: normal spacing first, then tight", () => {
  assert.deepEqual(plan(410, { qrStockPx: 0, plainStockPx: 0 }), { box: "plain", stock: false, snug: false, footer: true });
  assert.deepEqual(plan(425, { qrStockPx: 0, plainStockPx: 0 }), { box: "plain", stock: false, snug: true, footer: true });
});

test("a long invoice only counts the room on its last label", () => {
  assert.deepEqual(plan(547 + 300), { box: "qr", stock: true, snug: false, footer: true });
  assert.deepEqual(plan(547 * 2), { box: "none", stock: false, snug: false, footer: true });
});

const extras = (bodyPx: number, over: Partial<typeof base> = {}) => planInvoiceExtras({ ...base, ...over, bodyPx, weBuyPx: 20 });

test("We buy line: prints when it fits after the box, and never changes the box", () => {
  // 300 + 180 + 20 + 4 fits
  assert.deepEqual(extras(300), { box: "qr", stock: true, snug: false, footer: true, weBuy: true });
  // 350 + 180 + 4 fits, but not with 20 more: same box, no line
  assert.deepEqual(extras(350), { box: "qr", stock: true, snug: false, footer: true, weBuy: false });
  // the plain box leaves room the QR box didn't: 395 + 143 = 538, no room; 450 + 66 + 20 + 4 fits
  assert.deepEqual(extras(395), { box: "plain", stock: true, snug: false, footer: true, weBuy: false });
  assert.deepEqual(extras(450), { box: "small", stock: false, snug: false, footer: true, weBuy: true });
});

test("We buy line: still prints when there is no code", () => {
  assert.deepEqual(extras(520), { box: "none", stock: false, snug: false, footer: true, weBuy: true });
  assert.deepEqual(extras(530), { box: "none", stock: false, snug: false, footer: true, weBuy: false });
  // an invoice with no code at all (venue switched off)
  const none = { qrPx: 0, qrStockPx: 0, plainPx: 0, plainStockPx: 0, smallPx: 0 };
  assert.equal(extras(300, none).weBuy, true);
  assert.equal(planInvoiceExtras({ ...base, bodyPx: 300, weBuyPx: 0 }).weBuy, false);
});
