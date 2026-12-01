// Run: npx tsx --test lib/buying/deal-core.test.mts
import test from "node:test";
import assert from "node:assert/strict";
import { addBusinessDays, advance, balanceDueBy, centralDay, dayField, moneyField, nextStep, overdue, owed, paymentPlan, type DealFacts } from "./deal-core";

test("a third up front, the rest on inspection, to the cent", () => {
  assert.deepEqual(paymentPlan("300"), { first: "100.00", balance: "200.00" });
  assert.deepEqual(paymentPlan("100.00"), { first: "33.33", balance: "66.67" });
  assert.deepEqual(paymentPlan("0.02"), { first: "0.00", balance: "0.02" });
  assert.equal(paymentPlan(null), null);
  assert.equal(paymentPlan("0"), null);
  // The two parts always add back to the price.
  for (const p of ["1", "47.5", "199.99", "1250", "33.34"]) {
    const plan = paymentPlan(p)!;
    assert.equal((Number(plan.first) + Number(plan.balance)).toFixed(2), Number(p).toFixed(2));
  }
});

test("what is still owed", () => {
  assert.deepEqual(owed("100", []), { paid: "0.00", remaining: "100.00", overpaid: null, settled: false });
  assert.deepEqual(owed("100", ["33.33"]), { paid: "33.33", remaining: "66.67", overpaid: null, settled: false });
  assert.deepEqual(owed("100", ["33.33", "66.67"]), { paid: "100.00", remaining: "0.00", overpaid: null, settled: true });
  assert.deepEqual(owed("100", ["60", "60"]), { paid: "120.00", remaining: "0.00", overpaid: "20.00", settled: true });
  assert.equal(owed(null, ["5"]), null);
});

test("two business days after delivery", () => {
  assert.equal(balanceDueBy("2026-12-01"), "2026-12-03"); // Tue → Thu
  assert.equal(balanceDueBy("2026-12-03"), "2026-12-07"); // Thu → Mon
  assert.equal(balanceDueBy("2026-12-04"), "2026-12-08"); // Fri → Tue
  assert.equal(balanceDueBy("2026-12-05"), "2026-12-08"); // Sat → Tue
  assert.equal(balanceDueBy("2026-12-06"), "2026-12-08"); // Sun → Tue
  assert.equal(balanceDueBy("2026-12-30"), "2027-01-01"); // across the year (holidays aren't known)
  assert.equal(balanceDueBy(null), null);
  assert.equal(addBusinessDays("not a date", 2), null);
});

test("stages only move forward on their own, and closed stays closed", () => {
  assert.equal(advance("new", "agreed"), "agreed");
  assert.equal(advance("in_transit", "offer_sent"), "in_transit");
  assert.equal(advance("received", "received"), "received");
  assert.equal(advance("paid", "in_transit"), "paid");
  assert.equal(advance("declined", "agreed"), "declined");
});

test("what to do next", () => {
  const d = (over: Partial<DealFacts>): DealFacts => ({ stage: "new", agreedAmount: null, shippingPayer: null, trackingNumber: null, movingDay: null, receivedDay: null, payments: [], ...over });
  assert.match(nextStep(d({})).text, /reply/);
  assert.deepEqual(nextStep(d({ stage: "agreed", agreedAmount: "90", shippingPayer: "todd" })), { text: "Send the prepaid label.", due: null, urgent: true });
  assert.equal(nextStep(d({ stage: "agreed", agreedAmount: "90", shippingPayer: "seller" })).urgent, false);
  assert.deepEqual(nextStep(d({ stage: "in_transit", agreedAmount: "90", movingDay: "2026-12-02" })), { text: "Pay the first third: $30.00.", due: "2026-12-02", urgent: true });
  assert.deepEqual(nextStep(d({ stage: "in_transit", agreedAmount: "90", payments: ["10"] })), { text: "Pay the first third: $20.00.", due: null, urgent: true });
  assert.equal(nextStep(d({ stage: "in_transit", agreedAmount: "90", payments: ["30"] })).urgent, false);
  assert.deepEqual(nextStep(d({ stage: "received", agreedAmount: "90", receivedDay: "2026-12-04", payments: ["30"] })), { text: "Inspect it and pay the balance: $60.00.", due: "2026-12-08", urgent: true });
  assert.equal(nextStep(d({ stage: "received", agreedAmount: "90", receivedDay: "2026-12-04", payments: ["30", "60"] })).urgent, false);
  assert.equal(nextStep(d({ stage: "paid" })).text, "Done.");
});

test("late", () => {
  assert.equal(overdue("2026-12-08", "2026-12-09"), true);
  assert.equal(overdue("2026-12-08", "2026-12-08"), false);
  assert.equal(overdue(null, "2026-12-09"), false);
});

test("fields", () => {
  assert.equal(moneyField("$1,250"), "1250.00");
  assert.equal(moneyField(""), null);
  assert.equal(moneyField("lots"), undefined);
  assert.equal(dayField("2026-12-04"), "2026-12-04");
  assert.equal(dayField(""), null);
  assert.equal(dayField("12/4/2026"), undefined);
  assert.equal(dayField("2026-02-31"), undefined);
  assert.equal(centralDay(new Date("2026-12-02T03:30:00Z")), "2026-12-01");
});
