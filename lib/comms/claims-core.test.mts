// Run: npx tsx --test lib/comms/claims-core.test.mts
import test from "node:test";
import assert from "node:assert/strict";
import { planClaim, windowState, type ClaimFacts } from "./claims-core";

const SHIP = new Date("2026-11-01T15:00:00Z");
const f = (over: Partial<ClaimFacts> = {}): ClaimFacts => ({ venue: "ebay", shippedAt: SHIP, trackingNumber: "9400111111111111111111", carrier: "USPS", labelVia: null, itemTotal: 34.5, itemCount: 1, ...over });
const day = (d: Date | null) => d?.toISOString().slice(0, 10);

test("Standard Envelope: 30 to 90 days, $20 or $50, never more than the sold price", () => {
  const p = planClaim(f({ trackingNumber: "ESUS123456789", itemTotal: 12.75 }), "lost");
  assert.deepEqual([p.route, day(p.earliest), day(p.latest), p.cap, p.amount], ["ese", "2026-12-01", "2027-01-30", 20, 12.75]);
  assert.equal(planClaim(f({ trackingNumber: "ESUS1", itemTotal: 34.5 }), "lost").amount, 20);
  const combined = planClaim(f({ trackingNumber: "esus1", itemTotal: 64, itemCount: 3 }), "lost");
  assert.deepEqual([combined.cap, combined.amount], [50, 50]);
  assert.equal(day(planClaim(f({ trackingNumber: "ESUS1" }), "damaged").earliest), "2026-11-01");
});

test("USPS: 6 to 60 days for lost, at once for damaged; Pirate Ship proof named", () => {
  const p = planClaim(f(), "lost");
  assert.deepEqual([p.route, day(p.earliest), day(p.latest), p.cap, p.amount], ["usps", "2026-11-07", "2026-12-31", null, 34.5]);
  assert.equal(day(planClaim(f(), "damaged").earliest), "2026-11-01");
  assert.ok(planClaim(f({ labelVia: "pirate_ship" }), "lost").notes.some((n) => /Pirate Ship/.test(n)));
  assert.ok(!p.notes.some((n) => /Pirate Ship/.test(n)));
});

test("nothing to claim: not shipped, stamped mail, another carrier", () => {
  assert.equal(planClaim(f({ shippedAt: null }), "lost").route, "none");
  assert.match(planClaim(f({ trackingNumber: null }), "lost").notes[0], /Stamped mail/);
  assert.match(planClaim(f({ carrier: "UPS", trackingNumber: "1Z999AA10123456784" }), "lost").notes[0], /UPS/);
});

test("where today falls in the window", () => {
  const e = new Date("2026-12-01T00:00:00Z");
  const l = new Date("2027-01-30T00:00:00Z");
  assert.equal(windowState(e, l, new Date("2026-11-20T00:00:00Z")), "too_early");
  assert.equal(windowState(e, l, new Date("2026-12-05T00:00:00Z")), "open");
  assert.equal(windowState(e, l, new Date("2027-01-25T00:00:00Z")), "closing");
  assert.equal(windowState(e, l, new Date("2027-02-01T00:00:00Z")), "closed");
  assert.equal(windowState(null, null), "unknown");
});
