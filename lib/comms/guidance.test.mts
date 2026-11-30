// Run: npx tsx --test lib/comms/guidance.test.mts
import test from "node:test";
import assert from "node:assert/strict";
import { labelType, shipSummary } from "./guidance";

test("label type in words", () => {
  assert.match(labelType({ shippedAt: "2026-11-03T15:00:00Z", trackingNumber: "ESUS123456789", carrier: "USPS", status: "shipped" }), /Standard Envelope/);
  assert.equal(labelType({ shippedAt: "2026-11-03T15:00:00Z", trackingNumber: "9400111899223344556677", carrier: null, status: "shipped" }), "USPS with tracking");
  assert.match(labelType({ shippedAt: "2026-11-03T15:00:00Z", trackingNumber: null, carrier: null, status: "shipped" }), /without tracking/);
  assert.equal(labelType({ shippedAt: null, trackingNumber: null, carrier: null, status: "to_pick" }), "not shipped yet");
});

test("ship summary states the facts a reply needs", () => {
  const s = shipSummary({ shippedAt: "2026-11-03T15:00:00Z", trackingNumber: "ESUS123456789", carrier: null, status: "shipped" }, new Date("2026-11-13T15:00:00Z"));
  assert.match(s, /Shipped November 3 \(10 days ago\) by eBay Standard Envelope/);
  assert.match(s, /Tracking number ESUS123456789/);
  assert.match(s, /at least 50 more days/);
  assert.equal(shipSummary({ shippedAt: null, trackingNumber: null, carrier: null, status: "to_pick" }), "This order has not shipped yet.");
});
