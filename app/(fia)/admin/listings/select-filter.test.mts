// Run: npx tsx --test "app/(fia)/admin/listings/select-filter.test.mts"
import test from "node:test";
import assert from "node:assert/strict";
import { NO_FILTERS, NONE, applyFilters, dayOf, menuValues, type FilterDraft } from "./select-filter";

const d = (id: string, more: Partial<FilterDraft> = {}): FilterDraft => ({
  id, status: "review", source: "scans", sourceLabel: null, title: `Item ${id}`, titleHint: null, binSku: "NA1", price: 10, createdAt: "2027-01-01 12:00:00",
  confidence: 0.9, generationError: null, weightOz: 1, shippingProfile: "envelope", storeCategoryIds: ["1"], haul: "h", lotOf: null, fixState: null, ...more,
});
const ids = (list: FilterDraft[]) => list.map((x) => x.id).join("");
const LIST = [
  d("a", { title: "Lot of 12 Linen Postcards", price: 24 }),
  d("b", { haul: null, binSku: " ", confidence: 0.5 }),
  d("c", { price: null, confidence: null, title: null, titleHint: "linen card", lotOf: 3 }),
];
const run = (f: object) => ids(applyFilters(LIST, { ...NO_FILTERS, ...f }, { a: "tes", b: "fia" }));

test("no filters shows everything; filters combine", () => {
  assert.equal(run({}), "abc");
  assert.equal(run({ words: "LINEN" }), "ac");
  assert.equal(run({ words: "linen", store: "tes" }), "a");
});
test("menus: store, lots, and values that are missing", () => {
  assert.equal(run({ store: NONE }), "c");
  assert.equal(run({ kind: "lot" }), "ac");
  assert.equal(run({ haul: NONE }), "b");
  assert.equal(run({ bin: NONE }), "b");
  assert.deepEqual(menuValues(LIST, "haul", {}), [["h", 2], [NONE, 1]]);
});
test("price and confidence leave out drafts without one", () => {
  assert.equal(run({ min: "0" }), "ab");
  assert.equal(run({ max: "$10" }), "b");
  assert.equal(run({ sure: "low" }), "b");
  assert.equal(run({ needs: "price" }), "c");
});
test("days are Central, whatever the time looks like", () => {
  assert.equal(dayOf("2027-01-02 03:00:00"), "2027-01-01");
  assert.equal(dayOf("2027-01-02T03:00:00.000Z"), "2027-01-01");
  assert.equal(dayOf("Sat Jan 02 2027 03:00:00 GMT+0000 (Coordinated Universal Time)"), "2027-01-01");
  assert.equal(dayOf("2027-01-02 03:00:00+00"), "2027-01-01");
  assert.equal(dayOf("2027-01-02 12:00:00"), "2027-01-02");
});
