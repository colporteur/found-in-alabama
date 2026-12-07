// Run: npx tsx --test lib/comms/feedback-link-core.test.mts
// Ids and names below are made up.
import test from "node:test";
import assert from "node:assert/strict";
import { feedbackLink } from "./feedback-link-core";

test("eBay: the order's page, only for a real order number", () => {
  assert.equal(feedbackLink("ebay", { ebayOrderId: "11-22222-33333" })?.url, "https://www.ebay.com/mesh/ord/details?orderid=11-22222-33333");
  assert.equal(feedbackLink("ebay", { ebayOrderId: null }), null);
  assert.equal(feedbackLink("ebay", { ebayOrderId: "11-22222-33333&x=1" }), null);
});

test("Mercari: the order status page, only for an item id", () => {
  assert.equal(feedbackLink("mercari", { mercariItemId: "m12345678901" })?.url, "https://www.mercari.com/transaction/order_status/m12345678901/");
  assert.equal(feedbackLink("mercari", { mercariItemId: "12345678901" }), null);
  assert.equal(feedbackLink("mercari", {}), null);
});

test("Depop: the Sold list, with the buyer's name to search", () => {
  const l = feedbackLink("depop", { buyer: "@some_buyer" });
  assert.deepEqual([l?.url, l?.copy], ["https://www.depop.com/sellinghub/sold-items/", "some_buyer"]);
  assert.match(l!.hint, /Search some_buyer/);
  assert.equal(feedbackLink("depop", { buyer: null }), null);
  assert.equal(feedbackLink("depop", { buyer: "not a name <b>" }), null);
});

test("marketplaces where a seller can't leave feedback get no link", () => {
  for (const v of ["poshmark", "whatnot", "etsy", "hip", "fia", "tes"]) assert.equal(feedbackLink(v, { buyer: "someone", ebayOrderId: "11-22222-33333", mercariItemId: "m12345678901" }), null, v);
});
