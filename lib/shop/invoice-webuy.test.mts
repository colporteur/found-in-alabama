// Run: npx tsx --test lib/shop/invoice-webuy.test.mts
import test from "node:test";
import assert from "node:assert/strict";
import { flaggedSet, pickWeBuy } from "./invoice-webuy";

const tes = new Set(["postcards", "trade-cards"]);
const al = flaggedSet([
  { categoryId: "alabama", parentCategoryId: null, flagged: true },
  { categoryId: "al-football", parentCategoryId: "alabama", flagged: false },
  { categoryId: "postcards", parentCategoryId: null, flagged: false },
]);
const line = (...cats: string[]) => ({ price: 5, cats });

test("flaggedSet: a flagged category brings its subcategories", () => {
  assert.deepEqual([...al].sort(), ["al-football", "alabama"]);
});

test("pickWeBuy: mostly ephemera points at TES", () => {
  assert.equal(pickWeBuy([line("postcards")], tes, al), "tes");
  assert.equal(pickWeBuy([line("postcards"), line("trade-cards"), line("clothing")], tes, al), "tes");
});

test("pickWeBuy: mostly Alabama points at FIA, and wins over ephemera", () => {
  assert.equal(pickWeBuy([line("al-football")], tes, al), "fia");
  assert.equal(pickWeBuy([line("postcards", "alabama")], tes, al), "fia");
});

test("pickWeBuy: half or less, or unknown categories, gets no line", () => {
  assert.equal(pickWeBuy([line("postcards"), line("clothing")], tes, al), null);
  assert.equal(pickWeBuy([line("clothing")], tes, al), null);
  assert.equal(pickWeBuy([line()], tes, al), null);
  assert.equal(pickWeBuy([], tes, al), null);
  // lines with no known category don't count against the rest
  assert.equal(pickWeBuy([line("postcards"), line()], tes, al), "tes");
});
