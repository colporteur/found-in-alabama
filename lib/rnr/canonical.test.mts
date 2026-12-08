// Run: npx tsx --test lib/rnr/canonical.test.mts
import test from "node:test";
import assert from "node:assert/strict";
import { canonicalFor } from "./canonical";
import type { Placement } from "../sites";

const p = (home: Placement["home"], shownOn: Placement["shownOn"]): Placement => ({ home, shownOn, rnrByFlagOnly: false });
const gospel = p("rnr", ["fia", "rnr"]);
const religionBook = p("rnr", ["fia", "tes", "rnr"]);
const sheetMusic = p("tes", ["fia", "tes", "rnr"]);
const flagged = p("fia", ["fia", "rnr"]);
const postcard = p("tes", ["fia", "tes"]);

test("before launch the two older stores keep their own URLs", () => {
  for (const pl of [gospel, religionBook, sheetMusic, postcard, null]) {
    assert.equal(canonicalFor("123456", "fia", pl, false), "/item/123456");
    assert.equal(canonicalFor("123456", "tes", pl, false), "/item/123456");
  }
});

test("once live, pages for R&R-homed items point to R&R", () => {
  assert.equal(canonicalFor("123456", "fia", gospel, true), "https://revelryandreverence.com/item/123456");
  assert.equal(canonicalFor("123456", "tes", religionBook, true), "https://revelryandreverence.com/item/123456");
  assert.equal(canonicalFor("123456", "fia", sheetMusic, true), "/item/123456");
  assert.equal(canonicalFor("123456", "tes", postcard, true), "/item/123456");
  assert.equal(canonicalFor("123456", "fia", flagged, true), "/item/123456");
});

test("an R&R page points to the item's home store", () => {
  assert.equal(canonicalFor("123456", "rnr", gospel, true), "/item/123456");
  assert.equal(canonicalFor("123456", "rnr", sheetMusic, true), "https://theephemeralstate.com/item/123456");
  assert.equal(canonicalFor("123456", "rnr", flagged, true), "https://www.foundinalabama.com/item/123456");
  assert.equal(canonicalFor("123456", "rnr", null, true), "/item/123456");
});
