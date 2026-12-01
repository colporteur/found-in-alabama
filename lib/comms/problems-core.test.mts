// Run: npx tsx --test lib/comms/problems-core.test.mts
// Notice wording is eBay's own, sampled Nov 2026; every number, name and
// message below is made up.
import test from "node:test";
import assert from "node:assert/strict";
import { buildReport, mergeKind, rateText, readMessages, readNotice, shipMethod, type Pkg, type Prob } from "./problems-core";

test("eBay notices: requests, returns, cases, refunds and cancellations", () => {
  const inr = readNotice("    Your buyer opened an item not received request: Request 5300000001   ", "Your buyer has not received their item.");
  assert.deepEqual([inr?.key, inr?.kind, inr?.escalated], ["req:5300000001", "not_received", false]);
  assert.equal(readNotice("Reminder, please resolve this item not received request by Nov 28, 2026: Request 5300000001", "")?.key, "req:5300000001");
  assert.deepEqual([readNotice("You’ve got a new return request 5300000002", null)?.key, readNotice("You've got a new return request 5300000002", null)?.kind], ["req:5300000002", "return"]);
  const issued = readNotice("Return 5300000002: Refund issued", "Refund details Total refunded -$18.40 Order total $0.00");
  assert.deepEqual([issued?.key, issued?.kind, issued?.refunded], ["req:5300000002", "return", 18.4]);
  assert.equal(readNotice("Return 5300000002: Return approved", "Total refunded -$18.40")?.refunded, null);
  assert.equal(readNotice("This return is complete: Return 5300000002", "")?.closed, true);
  assert.equal(readNotice("The item has been shipped : Return 5300000002", "")?.key, "req:5300000002");
  const cs = readNotice("Case # 5300000003: Buyer contacted Customer Service", "See case details Order number: 11-22222-33333 Buyer: someone Case #: 5300000003");
  assert.deepEqual([cs?.key, cs?.kind, cs?.escalated, cs?.closed, cs?.orderRef], ["req:5300000003", null, true, false, "11-22222-33333"]);
  assert.equal(readNotice("Case # 5300000003 eBay has made a final decision in this case.", "")?.closed, true);
  assert.equal(readNotice("Request 5300000001 was closed by the buyer", "")?.closed, true);
  const refund = readNotice("    Order 11-22222-33333 has been refunded", "You've refunded the buyer Amount paid $22.60 Total refunded -$11.30 Order total $11.30");
  assert.deepEqual([refund?.key, refund?.kind, refund?.refunded, refund?.orderRef], ["refund:11-22222-33333", "refund", 11.3, "11-22222-33333"]);
  assert.deepEqual([readNotice("A buyer wants to cancel an order", "Order number: 11-22222-33333")?.key, readNotice("A buyer wants to cancel an order", "")?.key], ["cancel:11-22222-33333", null]);
  assert.equal(readNotice("This order was canceled 11-22222-33333", "")?.closed, true);
});

test("eBay notices that aren't a problem with a package", () => {
  for (const t of ["We sent your payout", "Your funds are on hold due to a case", "Good news – your buyer's item arrived!", "We hid some of your listings: Offering to buy or sell outside of eBay policy", "The offer you received has been retracted", null])
    assert.equal(readNotice(t, "Order number: 11-22222-33333"), null, String(t));
});

const SOLD = new Date("2026-11-01T15:00:00Z");
const at = (days: number) => new Date(SOLD.getTime() + days * 86400_000);

test("buyer messages: what went wrong, by their wording", () => {
  const k = (text: string, days = 10) => readMessages([{ at: at(days), text }], SOLD)?.kind ?? null;
  assert.equal(k("Hi, I still haven't received the postcard. Can you check?"), "not_received");
  assert.equal(k("This never arrived."), "not_received");
  assert.equal(k("Tracking says delivered but nothing is in my mailbox"), "not_received");
  assert.equal(k("The plate arrived broken in three pieces"), "damaged");
  assert.equal(k("it came badly bent, the envelope was folded"), "damaged");
  assert.equal(k("The envelope was soaked"), "damaged");
  assert.equal(k("You sent the wrong card, I ordered the 1987 one"), "not_as_described");
  assert.equal(k("Two pages are missing from the booklet"), "not_as_described");
  assert.equal(k("I'd like to return this please"), "return");
  assert.equal(k("Can I get a refund?"), "return");
  assert.equal(k("Please cancel my order, I bought it by mistake", 0), "cancel");
  assert.equal(k("It arrived damaged and I want a refund"), "damaged");
});

test("buyer messages that are not problems", () => {
  const k = (text: string, days = 10) => readMessages([{ at: at(days), text }], SOLD);
  assert.equal(k("Thank you, it arrived today and it's perfect!"), null);
  assert.equal(k("Do you combine shipping? I'll return to buy more."), null);
  assert.equal(k("Is the cover torn anywhere?"), null);
  // Too early to call a package lost.
  assert.equal(k("I haven't received a tracking number yet", 2), null);
  // Written before the sale: a question about the listing, not a problem.
  assert.equal(k("Is it broken? It was damaged in the photo I think", -3), null);
  assert.equal(readMessages([{ at: null, text: "   " }]), null);
});

test("buyer messages: the first time the stronger thing was said", () => {
  const r = readMessages([{ at: at(6), text: "It still has not arrived" }, { at: at(9), text: "It came today but it was crushed" }, { at: at(10), text: "refund please" }], SOLD);
  assert.deepEqual([r?.kind, r?.at?.toISOString()], ["damaged", at(9).toISOString()]);
});

test("mergeKind keeps whichever says more", () => {
  assert.equal(mergeKind("return", "damaged"), "damaged");
  assert.equal(mergeKind("not_received", "return"), "not_received");
  assert.equal(mergeKind("other", "refund"), "refund");
  assert.equal(mergeKind("refund", null), "refund");
});

test("shipping method and rate wording", () => {
  assert.equal(shipMethod({ trackingNumber: "ESUS123456789", labelVia: "pirate_ship" }), "ese");
  assert.equal(shipMethod({ trackingNumber: "9400111111111111111111", labelVia: "pirate_ship" }), "pirate_ship");
  assert.equal(shipMethod({ trackingNumber: "9400111111111111111111", labelVia: null }), "tracked");
  assert.equal(shipMethod({ trackingNumber: null, labelVia: null }), "unknown");
  assert.deepEqual([rateText(3, 120), rateText(1, 8), rateText(0, 0), rateText(2, 0)], ["3 of 120 (2.5%)", "1 of 8", "—", "2"]);
});

test("the report counts each package once, against packages shipped in the period", () => {
  const since = new Date("2026-10-01T00:00:00Z");
  const pkg = (id: string, over: Partial<Pkg> = {}): Pkg => ({ id, venue: "ebay", shippedAt: new Date("2026-11-10T18:00:00Z"), trackingNumber: null, labelVia: null, ...over });
  const pkgs = [
    pkg("a", { trackingNumber: "ESUS1" }),
    pkg("b", { trackingNumber: "ESUS2" }),
    pkg("c", { trackingNumber: "9400111111111111111111" }),
    pkg("d", { venue: "depop", shippedAt: new Date("2026-10-20T18:00:00Z") }),
    pkg("old", { shippedAt: new Date("2026-09-01T18:00:00Z") }),
  ];
  const prob = (id: string, over: Partial<Prob>): Prob => ({ id, venue: "ebay", kind: "other", orderId: null, openedAt: new Date("2026-11-20T00:00:00Z"), escalated: false, refunded: null, source: "ebay", ...over });
  const r = buildReport(
    pkgs,
    [
      prob("1", { kind: "not_received", orderId: "a", escalated: true }),
      prob("2", { kind: "refund", orderId: "a", refunded: 9.5 }),
      prob("3", { kind: "damaged", orderId: "c", source: "message" }),
      prob("4", { kind: "return", orderId: "old" }),
      prob("5", { kind: "return" }),
      prob("6", { kind: "cancel", orderId: "b" }),
      prob("7", { kind: "return", openedAt: new Date("2026-08-01T00:00:00Z") }),
    ],
    since
  );
  assert.deepEqual([r.shipped, r.withProblem, r.unmatched, r.cancels, r.refunded, r.escalated], [4, 2, 1, 1, 9.5, 1]);
  assert.deepEqual(r.byKind.map((k) => [k.kind, k.n, k.escalated, k.refunded]), [["not_received", 1, 1, 9.5], ["damaged", 1, 0, 0]]);
  assert.deepEqual(r.byMethod.map((m) => [m.key, m.shipped, m.problems, m.notReceived, m.damaged]), [["ese", 2, 1, 1, 0], ["tracked", 1, 1, 0, 1], ["unknown", 1, 0, 0, 0]]);
  assert.deepEqual(r.byVenue.map((v) => [v.key, v.shipped, v.problems]), [["ebay", 3, 2], ["depop", 1, 0]]);
  assert.deepEqual(r.byMonth.map((m) => [m.label, m.shipped, m.problems]), [["Nov 2026", 3, 2], ["Oct 2026", 1, 0]]);
});
