// Run: npx tsx --test lib/gift/core.test.mts
// Every name and address below is made up.
import test from "node:test";
import assert from "node:assert/strict";
import { cleanCode } from "../shop/coupons";
import { cleanGiftCode, cleanGiftPurchase, dollars, giftAmount, giftExpiry, longDate, maskGiftCode, newGiftCode, parseCents, planPayment, showGiftCode } from "./core";

test("codes: shape, typing, display", () => {
  const seen = new Set<string>();
  for (let i = 0; i < 200; i++) {
    const c = newGiftCode();
    assert.match(c, /^GIFT[A-HJKMNP-Z2-9]{12}$/);
    assert.equal(cleanGiftCode(c), c);
    assert.equal(cleanGiftCode(showGiftCode(c).toLowerCase()), c);
    seen.add(c);
  }
  assert.equal(seen.size, 200);
  assert.equal(showGiftCode("GIFT7K3QX9BM2TRW"), "GIFT-7K3Q-X9BM-2TRW");
  assert.equal(maskGiftCode("GIFT7K3QX9BM2TRW"), "GIFT-••••-••••-2TRW");
  assert.equal(cleanGiftCode("  gift 7k3q x9bm 2trw "), "GIFT7K3QX9BM2TRW");
  assert.equal(cleanGiftCode("GIFT-7K3Q-X9BM"), null);
  assert.equal(cleanGiftCode("FIA7K3QX9"), null);
  assert.equal(cleanGiftCode(""), null);
  assert.equal(cleanGiftCode(null), null);
});

test("a gift code is never taken for an invoice coupon code, or the reverse", () => {
  for (let i = 0; i < 50; i++) assert.equal(cleanCode(newGiftCode()), null);
  for (const c of ["FIA7K3QX9", "TESABCDEF", "REV234567", "FIAGIFT7K3QX9BM"]) assert.equal(cleanGiftCode(c), null);
});

test("money", () => {
  assert.equal(parseCents("$25"), 2500);
  assert.equal(parseCents("19.99"), 1999);
  assert.equal(parseCents("1,000"), 100000);
  assert.equal(parseCents("12.345"), null);
  assert.equal(parseCents("-5"), null);
  assert.equal(parseCents("abc"), null);
  assert.equal(dollars(1500), "$15.00");
  assert.equal(dollars(5), "$0.05");
  assert.deepEqual(giftAmount("15"), { ok: true, cents: 1500 });
  assert.deepEqual(giftAmount("250"), { ok: true, cents: 25000 });
  assert.equal(giftAmount("14.99").ok, false);
  assert.equal(giftAmount("250.01").ok, false);
  assert.equal(giftAmount("").ok, false);
});

test("expiry is five years on", () => {
  assert.equal(giftExpiry(new Date("2026-12-14T19:00:00Z")).toISOString(), "2031-12-14T19:00:00.000Z");
  assert.equal(longDate("2031-12-14"), "December 14, 2031");
});

const base = { site: "tes", amount: "50", delivery: "email", recipientName: "Pat Example", recipientEmail: "Pat@Example.org", recipientEmailAgain: "pat@example.org ", fromName: "Lee Sample", message: "Merry Christmas!" };

test("an emailed certificate", () => {
  const r = cleanGiftPurchase(base, "2026-12-14");
  assert.ok(r.ok);
  assert.deepEqual(r.purchase, { site: "tes", amountCents: 5000, delivery: "email", recipientName: "Pat Example", recipientEmail: "pat@example.org", fromName: "Lee Sample", message: "Merry Christmas!", sendOn: null, mailTo: null });
});

test("form problems are caught", () => {
  const bad = (over: Record<string, unknown>) => {
    const r = cleanGiftPurchase({ ...base, ...over }, "2026-12-14");
    assert.equal(r.ok, false);
    return r.ok ? "" : r.error;
  };
  assert.match(bad({ recipientEmailAgain: "pat@example.com" }), /don't match/);
  assert.match(bad({ recipientEmail: "pat@", recipientEmailAgain: "pat@" }), /doesn't look right/);
  assert.match(bad({ amount: "10" }), /start at \$15\.00/);
  assert.match(bad({ amount: "500" }), /up to \$250\.00/);
  assert.match(bad({ site: "ebay" }), /Unknown store/);
  assert.match(bad({ recipientName: "  " }), /recipient's name/);
  assert.match(bad({ fromName: "" }), /your name/);
  assert.match(bad({ sendOn: "2026-12-01" }), /already passed/);
  assert.match(bad({ sendOn: "2028-01-01" }), /up to a year/);
  assert.match(bad({ sendOn: "Christmas" }), /send date/);
});

test("send on a date; today means now", () => {
  const later = cleanGiftPurchase({ ...base, sendOn: "2026-12-25" }, "2026-12-14");
  assert.ok(later.ok);
  assert.equal(later.purchase.sendOn, "2026-12-25");
  const now = cleanGiftPurchase({ ...base, sendOn: "2026-12-14" }, "2026-12-14");
  assert.ok(now.ok);
  assert.equal(now.purchase.sendOn, null);
});

test("a mailed certificate needs an address, not an email", () => {
  const r = cleanGiftPurchase({ site: "fia", amount: 25, delivery: "mail", recipientName: "Pat Example", fromName: "Lee", mailTo: { line1: "12 Sample St", city: "Ashland", state: "al", zip: "36251" } }, "2026-12-14");
  assert.ok(r.ok);
  assert.equal(r.purchase.recipientEmail, null);
  assert.deepEqual(r.purchase.mailTo, { name: "Pat Example", line1: "12 Sample St", line2: null, city: "Ashland", state: "AL", zip: "36251" });
  assert.equal(cleanGiftPurchase({ site: "fia", amount: 25, delivery: "mail", recipientName: "Pat", fromName: "Lee", mailTo: { line1: "12 Sample St", city: "Ashland", state: "Alabama", zip: "3625" } }, "2026-12-14").ok, false);
});

test("the message is trimmed and capped", () => {
  const r = cleanGiftPurchase({ ...base, message: `  ${"x".repeat(900)}  ` }, "2026-12-14");
  assert.ok(r.ok);
  assert.equal(r.purchase.message?.length, 500);
});

const plan = (over: Partial<Parameters<typeof planPayment>[0]>) =>
  planPayment({ merchandiseCents: 4000, shippingCents: 500, giftPurchaseCents: 0, couponPercent: null, cardBalancesCents: [], ...over });

test("payment: nothing applied is the plain order", () => {
  const p = plan({});
  assert.equal(p.chargeCents, 4500);
  assert.equal(p.stripeAmountOffCents, 0);
  assert.equal(p.stripeShippingCents, 500);
});

test("payment: a certificate covers the whole order, shipping included", () => {
  const p = plan({ cardBalancesCents: [10000] });
  assert.equal(p.giftAppliedCents, 4500);
  assert.equal(p.giftOnShippingCents, 500);
  assert.equal(p.giftOnItemsCents, 4000);
  assert.equal(p.stripeShippingCents, 0);
  assert.equal(p.stripeAmountOffCents, 4000);
  assert.equal(p.chargeCents, 0);
  assert.deepEqual(p.giftByCardCents, [4500]);
});

test("payment: a small certificate pays shipping first, the card pays the rest", () => {
  const p = plan({ cardBalancesCents: [1500] });
  assert.equal(p.giftOnShippingCents, 500);
  assert.equal(p.giftOnItemsCents, 1000);
  assert.equal(p.chargeCents, 3000);
  assert.equal(p.stripeAmountOffCents + p.chargeCents + p.giftOnShippingCents, 4500);
});

test("payment: the coupon lowers the items, then the certificate pays", () => {
  const p = plan({ couponPercent: 20, cardBalancesCents: [2000] });
  assert.equal(p.couponOffCents, 800);
  assert.equal(p.giftAppliedCents, 2000);
  assert.equal(p.chargeCents, 4000 - 800 + 500 - 2000);
  assert.equal(p.stripeAmountOffCents, 800 + 1500);
});

test("payment: a coupon never discounts a certificate being bought", () => {
  const p = plan({ giftPurchaseCents: 10000, couponPercent: 20 });
  assert.equal(p.couponOffCents, 800);
  assert.equal(p.chargeCents, 4000 - 800 + 500 + 10000);
});

test("payment: a certificate never pays for another certificate", () => {
  const p = plan({ merchandiseCents: 0, shippingCents: 0, giftPurchaseCents: 5000, cardBalancesCents: [20000] });
  assert.equal(p.giftAppliedCents, 0);
  assert.equal(p.chargeCents, 5000);
  const mixed = plan({ giftPurchaseCents: 5000, cardBalancesCents: [20000] });
  assert.equal(mixed.giftAppliedCents, 4500);
  assert.equal(mixed.chargeCents, 5000);
});

test("payment: two certificates are used in order", () => {
  const p = plan({ cardBalancesCents: [1000, 9000] });
  assert.deepEqual(p.giftByCardCents, [1000, 3500]);
  assert.equal(p.chargeCents, 0);
  assert.deepEqual(plan({ cardBalancesCents: [9000, 1000] }).giftByCardCents, [4500, 0]);
});

test("payment: never leaves the card a charge under 50 cents", () => {
  // $45.00 order, $44.80 on the certificate: 20 cents left would be refused.
  const p = plan({ cardBalancesCents: [4480] });
  assert.equal(p.chargeCents, 50);
  assert.equal(p.giftAppliedCents, 4450);
  assert.deepEqual(p.giftByCardCents, [4450]);
  // Exactly 50 cents left is fine as it is.
  assert.equal(plan({ cardBalancesCents: [4450] }).giftAppliedCents, 4450);
});

test("payment: the parts always add up", () => {
  for (const merch of [0, 199, 4000, 12345])
    for (const ship of [0, 73, 500])
      for (const gp of [0, 1500])
        for (const pct of [null, 20, 33.33, 100])
          for (const cards of [[], [1], [49], [5000], [300, 20000]]) {
            const p = planPayment({ merchandiseCents: merch, shippingCents: ship, giftPurchaseCents: gp, couponPercent: pct, cardBalancesCents: cards });
            const label = JSON.stringify({ merch, ship, gp, pct, cards });
            assert.equal(p.chargeCents, merch + gp + ship - p.couponOffCents - p.giftAppliedCents, label);
            assert.equal(p.chargeCents, merch + gp - p.stripeAmountOffCents + p.stripeShippingCents, label);
            assert.equal(p.giftByCardCents.reduce((a, b) => a + b, 0), p.giftAppliedCents, label);
            p.giftByCardCents.forEach((u, i) => assert.ok(u >= 0 && u <= cards[i], label));
            assert.ok(p.stripeAmountOffCents <= merch, label);
            assert.ok(p.stripeShippingCents >= 0 && p.chargeCents >= 0, label);
            assert.ok(p.chargeCents === 0 || p.chargeCents >= 50 || p.giftAppliedCents === 0, label);
          }
});
