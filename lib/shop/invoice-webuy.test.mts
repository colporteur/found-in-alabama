// Run: npx tsx --test lib/shop/invoice-webuy.test.mts
import test from "node:test";
import assert from "node:assert/strict";
import { flaggedSet, pickWeBuy } from "./invoice-webuy";

const tes = new Set(["postcards", "trade-cards", "indiana"]);
const al = flaggedSet([
  { categoryId: "alabama", parentCategoryId: null, flagged: true },
  { categoryId: "al-football", parentCategoryId: "alabama", flagged: false },
  { categoryId: "postcards", parentCategoryId: null, flagged: false },
]);
const line = (...cats: string[]) => ({ price: 5, cats });

test("flaggedSet: a flagged category brings its subcategories", () => {
  assert.deepEqual([...al].sort(), ["al-football", "alabama"]);
});

test("any ephemera item points at TES", () => {
  assert.equal(pickWeBuy([line("postcards")], tes, al), "tes");
  assert.equal(pickWeBuy([line("postcards"), line("clothing"), line("clothing")], tes, al), "tes");
});

test("any Alabama item points at FIA, and wins over ephemera", () => {
  assert.equal(pickWeBuy([line("al-football")], tes, al), "fia");
  assert.equal(pickWeBuy([line("postcards", "alabama")], tes, al), "fia");
  assert.equal(pickWeBuy([line("postcards"), line("clothing"), line("al-football")], tes, al), "fia");
});

test("unknown categories: the coupon's pitch decides", () => {
  // the Depop postcard whose eBay listing had left the mirror; Todd picked the Indiana shelf
  assert.equal(pickWeBuy([line()], tes, al, { site: "tes", cat: "indiana" }), "tes");
  assert.equal(pickWeBuy([], tes, al, { site: "tes", cat: null }), "tes");
  // "fia:<id>" pick of a TES shelf pitches FIA but is still paper
  assert.equal(pickWeBuy([line()], tes, al, { site: "fia", cat: "postcards" }), "tes");
  assert.equal(pickWeBuy([line()], tes, al, { site: "fia", cat: "al-football" }), "fia");
  assert.equal(pickWeBuy([line()], tes, al, { site: "fia", cat: null }), null);
});

test("an Alabama address gets the Alabama line when nothing else matched", () => {
  assert.equal(pickWeBuy([line("clothing")], tes, al, { site: "fia", cat: "clothing", alabamaAddress: true }), "fia");
  // ephemera to an Alabama address is still paper
  assert.equal(pickWeBuy([line("postcards")], tes, al, { site: "fia", cat: "postcards", alabamaAddress: true }), "tes");
});

test("nothing matched: no line", () => {
  assert.equal(pickWeBuy([line("clothing")], tes, al), null);
  assert.equal(pickWeBuy([], tes, al), null);
});

test("a package pitched to Revelry & Reverence: its own line in Alabama and Georgia, paper elsewhere", () => {
  const gospel = [line("gospel-lps")];
  assert.equal(pickWeBuy(gospel, tes, al, { site: "rnr", cat: "gospel-lps", nearAddress: true }), "rnr");
  assert.equal(pickWeBuy(gospel, tes, al, { site: "rnr", cat: "gospel-lps", alabamaAddress: true }), "rnr");
  assert.equal(pickWeBuy(gospel, tes, al, { site: "rnr", cat: "gospel-lps" }), "tes");
  assert.equal(pickWeBuy(gospel, tes, al, { site: "rnr", cat: null, nearAddress: false }), "tes");
  // An Alabama-shelf record pitched to R&R follows the R&R rule too.
  assert.equal(pickWeBuy([line("al-football")], tes, al, { site: "rnr", cat: "al-football" }), "tes");
  // The same records not pitched to R&R are untouched by this rule.
  assert.equal(pickWeBuy(gospel, tes, al, { site: "fia", cat: "gospel-lps", nearAddress: true }), null);
});
