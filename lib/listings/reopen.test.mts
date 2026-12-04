// Run: npx tsx --test lib/listings/reopen.test.mts
import test from "node:test";
import assert from "node:assert/strict";
import { parseReopenRef, reopenOf } from "./reopen";

test("a reopen request names its draft by id, Nifty id or the private-notes prefix", () => {
  const id = "df516316-6338-4b2b-b2a7-f971a2e3095c";
  assert.deepEqual(parseReopenRef({ draftId: id.toUpperCase() }), { draftId: id });
  assert.deepEqual(parseReopenRef({ niftyId: "b087025b-38a3-4017-b865-9c4edf14971a" }), { niftyId: "b087025b-38a3-4017-b865-9c4edf14971a" });
  assert.deepEqual(parseReopenRef({ draftPrefix: "DF516316" }), { prefix: "df516316" });
  // Nothing usable, and nothing that could widen a LIKE.
  assert.equal(parseReopenRef({ draftPrefix: "df5163%" }), null);
  assert.equal(parseReopenRef({ draftPrefix: "df51" }), null);
  assert.equal(parseReopenRef({}), null);
  // A row whose private notes lost the FIA id: by title (spaces tidied) and bin.
  assert.deepEqual(parseReopenRef({ title: "  Lot of 6 Home Depot  Atlanta 1996 Pins ", sku: "NA352" }), { title: "Lot of 6 Home Depot Atlanta 1996 Pins", sku: "NA352" });
  assert.deepEqual(parseReopenRef({ draftPrefix: "", title: "Lot of 6 Home Depot pins" }), { title: "Lot of 6 Home Depot pins", sku: null });
  assert.equal(parseReopenRef({ title: "Lot" }), null);
  // The id wins when the row has one.
  assert.deepEqual(parseReopenRef({ draftPrefix: "df516316", title: "Lot of 6 Home Depot pins" }), { prefix: "df516316" });
});

test("a draft is 'reopened' only while it carries the Nifty item to edit", () => {
  assert.equal(reopenOf(null), null);
  assert.equal(reopenOf({ reopen: {} }), null);
  assert.equal(reopenOf({ reopen: { niftyItemId: "x" } })?.niftyItemId, "x");
});
