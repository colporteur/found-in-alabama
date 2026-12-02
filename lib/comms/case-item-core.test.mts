// Run: npx tsx --test lib/comms/case-item-core.test.mts
// Titles and bins below are made up.
import test from "node:test";
import assert from "node:assert/strict";
import { bestTitleHits, settle, titleKey } from "./case-item-core";

test("titles are cut down to letters and digits", () => {
  assert.equal(titleKey("  Vintage 1908  Christmas Postcard: Little Girl "), "vintage1908christmaspostcardlittlegirl");
  assert.equal(titleKey("Bundle of Old Bottle Magazine May 1979... and 1 more item"), "oldbottlemagazinemay1979");
  assert.equal(titleKey("Old Bottle Magazine May 1979 Collector Is…"), "oldbottlemagazinemay1979collectoris");
  // An invisible mark a marketplace slipped in, and its own punctuation.
  assert.equal(titleKey("Bemis Kimball 2\u200e Elongated White Toilet Seat"), titleKey("Bemis Kimball 2 Elongated, White Toilet-Seat"));
  assert.equal(titleKey("Postcard..."), null, "too short to tell items apart");
  assert.equal(titleKey("Bundle"), null);
  assert.equal(titleKey(null), null);
});

test("the best title match: same title, then its start, then the longest title the text begins with", () => {
  const h = (bin: string, rank: 1 | 2 | 3, len: number) => ({ bin, title: bin, rank, len });
  assert.deepEqual(bestTitleHits([h("A", 2, 60), h("B", 1, 40), h("C", 3, 20)]), { hits: [h("B", 1, 40)], how: "title" });
  assert.deepEqual(bestTitleHits([h("A", 2, 60), h("C", 2, 70)])?.how, "title start");
  assert.deepEqual(bestTitleHits([h("short", 3, 20), h("long", 3, 75)]), { hits: [h("long", 3, 75)], how: "title" });
  assert.equal(bestTitleHits([]), null);
});

test("one bin when the items agree; a short list when they don't; nothing when it's a guess", () => {
  assert.deepEqual(settle([{ bin: "PC-014", title: "A" }, { bin: " PC-014 ", title: "B" }], "title"), { bin: "PC-014", title: "A", how: "title", maybe: [] });
  assert.deepEqual(settle([{ bin: "PC-020", title: "A" }, { bin: "PC-014", title: "B" }], "title start"), { bin: null, title: null, how: "title start", maybe: ["PC-014", "PC-020"] });
  assert.equal(settle([{ bin: null, title: "A" }, { bin: "", title: "B" }], "listing"), null);
  assert.equal(settle(["a", "b", "c", "d", "e"].map((b) => ({ bin: b, title: b })), "title start"), null);
  assert.equal(settle([], "listing"), null);
});
