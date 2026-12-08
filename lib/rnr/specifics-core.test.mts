// Run: npx tsx --test lib/rnr/specifics-core.test.mts
import test from "node:test";
import assert from "node:assert/strict";
import { detailRows, toSpecificsMap } from "./specifics-core";

test("toSpecificsMap keeps names with values", () => {
  assert.deepEqual(
    toSpecificsMap([
      { name: "Artist", values: ["Eric Clapton"] },
      { name: " Genre ", values: ["Rock", " "] },
      { name: "Empty", values: [] },
      { name: "", values: ["x"] },
    ]),
    { Artist: ["Eric Clapton"], Genre: ["Rock"] }
  );
});

test("detailRows: a 45, in buyer order, without the filler", () => {
  const rows = detailRows({
    Era: "1980s", Type: "Single", Color: "Black", Genre: ["Rock"], Speed: "45 RPM", Style: ["Pop Rock", "1980s"],
    Artist: ["Eric Clapton"], Format: "Record", Material: "Vinyl", "Case Type": "Paper Sleeve", "Record Size": '7"',
    "Record Label": "Warner Bros. Records", "Release Title": "Forever Man / See What Love Can Do",
    "Catalog Number": ["GWB 0538"], "Country of Origin": "United States",
  });
  assert.deepEqual(rows.map((r) => r.label), ["Artist", "Title", "Label", "Catalog number", "Format", "Size", "Speed", "Genre", "Style", "Sleeve or case"]);
  assert.equal(rows[0].value, "Eric Clapton");
  assert.equal(rows[8].value, "Pop Rock, 1980s");
});

test("detailRows: a book; empty and placeholder values are dropped", () => {
  const rows = detailRows({ Author: ["John Wesley"], "Book Title": "Sermons", Publisher: "N/A", Language: ["English"], Signed: "No", Topic: ["Theology", "Theology"] });
  assert.deepEqual(rows, [
    { label: "Author", value: "John Wesley" },
    { label: "Title", value: "Sermons" },
    { label: "Language", value: "English" },
    { label: "Topic", value: "Theology" },
  ]);
});

test("detailRows: nothing to show", () => {
  assert.deepEqual(detailRows(null), []);
  assert.deepEqual(detailRows({}), []);
  assert.deepEqual(detailRows({ Material: "Vinyl", Brand: "Unbranded" }), []);
  assert.deepEqual(detailRows("oops"), []);
});
