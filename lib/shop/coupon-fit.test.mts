// Run: npx tsx --test lib/shop/coupon-fit.test.mts
import test from "node:test";
import assert from "node:assert/strict";
import { planCouponLayout } from "./coupon-fit";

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
