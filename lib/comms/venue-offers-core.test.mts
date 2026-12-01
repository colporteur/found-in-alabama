// Run: npx tsx --test lib/comms/venue-offers-core.test.mts
// Every name, number and title below is made up.
import test from "node:test";
import assert from "node:assert/strict";
import { cleanVenueOffers, isOfferVenue, parseExpiry } from "./venue-offers-core";

const NOW = new Date("2026-12-01T19:00:00Z");

test("expiry: Whatnot's date is the end of that day in Alabama; Mercari's is a countdown", () => {
  assert.equal(parseExpiry("whatnot", "12/31/2026", NOW)?.toISOString(), "2027-01-01T05:59:00.000Z");
  assert.equal(parseExpiry("whatnot", "7/4/2026", NOW)?.toISOString(), "2026-07-05T04:59:00.000Z");
  assert.equal(parseExpiry("whatnot", "soon", NOW), null);
  assert.equal(parseExpiry("whatnot", "13/40/2026", NOW), null);
  assert.equal(parseExpiry("mercari", "Expires: 17h 10m", NOW)?.toISOString(), "2026-12-02T12:10:00.000Z");
  assert.equal(parseExpiry("mercari", "Expires: 45m", NOW)?.toISOString(), "2026-12-01T19:45:00.000Z");
  assert.equal(parseExpiry("mercari", "Expires: 1d 2h", NOW)?.toISOString(), "2026-12-02T21:00:00.000Z");
  assert.equal(parseExpiry("mercari", "Expired", NOW), null);
  assert.equal(parseExpiry("mercari", "Accepted", NOW), null);
});

test("Whatnot offers: kept with buyer, title, both prices and a stable key", () => {
  const raw = [
    { title: "Old  Chicago Newspaper Ad", listed: 37.87, status: "Awaiting action", user: "buyer_w", amount: 30.29, dateText: "12/01/2026", expText: "12/31/2026" },
    { title: "Old Chicago Newspaper Ad", listed: 37.87, user: "Buyer_W", amount: 30.29, expText: "12/31/2026" }, // the same offer again
    { title: "Old Chicago Newspaper Ad", listed: 37.87, user: "buyer_w", amount: 32, expText: "12/31/2026" }, // a new, higher one
    { title: "", listed: 5, user: "no_title", amount: 4 },
    { title: "No buyer", listed: 5, user: "", amount: 4 },
    { title: "Bad amount", listed: 5, user: "x", amount: "free" },
    { title: "Odd name", listed: 5, user: "<script>", amount: 4 },
    null,
  ];
  const r = cleanVenueOffers("whatnot", raw, NOW);
  assert.deepEqual(r.map((o) => [o.buyer, o.title, o.amount, o.asking, o.itemRef]), [["buyer_w", "Old Chicago Newspaper Ad", 30.29, 37.87, null], ["buyer_w", "Old Chicago Newspaper Ad", 32, 37.87, null]]);
  assert.match(r[0].key, /^wn\|buyer_w\|[0-9a-f]{12}\|30\.29$/);
  assert.notEqual(r[0].key, r[1].key);
  assert.equal(r[0].expiresAt?.toISOString(), "2027-01-01T05:59:00.000Z");
});

test("Mercari offers: keyed by item and amount; the list has no buyer or title", () => {
  const r = cleanVenueOffers("mercari", [{ itemId: "m12345678901", amount: 4.41, listed: 5.87, expText: "Expires: 17h 10m", timeText: "6h" }, { itemId: "javascript:alert(1)", amount: 4 }, { itemId: "m12345678901", amount: 4.41 }], NOW);
  assert.deepEqual(r.map((o) => [o.key, o.itemRef, o.buyer, o.title, o.amount, o.asking]), [["mc|m12345678901|4.41", "m12345678901", null, null, 4.41, 5.87]]);
  assert.deepEqual(cleanVenueOffers("mercari", "not a list"), []);
  assert.equal(cleanVenueOffers("mercari", Array.from({ length: 100 }, (_, i) => ({ itemId: `m${1000000 + i}`, amount: 5 }))).length, 60);
});

test("only Whatnot and Mercari are read this way", () => {
  assert.deepEqual(["whatnot", "mercari", "ebay", "depop", null].map(isOfferVenue), [true, true, false, false, false]);
});
