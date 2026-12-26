import assert from "node:assert/strict";
import { test } from "node:test";
import { itemIdFromPath, shelfFor, soldLabel } from "./sold-core";

test("sold date is the day in Alabama", () => {
  assert.equal(soldLabel("2026-12-26 01:30:14.143973"), "Sold Dec 25, 2026"); // 7:30 pm the day before, UTC-6
  assert.equal(soldLabel("2026-07-04 18:00:00"), "Sold Jul 4, 2026");
  assert.equal(soldLabel(new Date("2026-07-05T03:00:00Z")), "Sold Jul 4, 2026");
  assert.equal(soldLabel("nonsense"), "Sold");
});

test("the way back is only offered for the item that was opened, inside this site", () => {
  assert.equal(itemIdFromPath("/item/118000000001"), "118000000001");
  assert.equal(itemIdFromPath("/rnr/item/118000000001"), "118000000001");
  assert.equal(itemIdFromPath("/shop/railroads"), null);
  const s = (x: object) => JSON.stringify({ id: "118000000001", path: "/shop/railroads", name: "Railroads", y: 900, ...x });
  assert.deepEqual(shelfFor(s({}), "118000000001"), { id: "118000000001", path: "/shop/railroads", name: "Railroads", y: 900 });
  assert.equal(shelfFor(s({}), "118000000002"), null);
  assert.equal(shelfFor(s({ path: "//evil.example" }), "118000000001"), null);
  assert.equal(shelfFor(s({ path: "https://evil.example" }), "118000000001"), null);
  assert.equal(shelfFor(null, "118000000001"), null);
  assert.equal(shelfFor("{broken", "118000000001"), null);
});
