import test from "node:test";
import assert from "node:assert/strict";
import { captureIsSold } from "./sold-rule.ts";

const legs = (o: Record<string, string>) => Object.fromEntries(Object.entries(o).map(([k, status]) => [k, { status }]));

test("sold on eBay, only the suspended Etsy shop still says Listed", () => {
  assert.equal(captureIsSold("LISTED", legs({ eBay: "SOLD", Etsy: "LISTED", Poshmark: "DELISTED", Mercari: "DELISTED" })), true);
});
test("Nifty's own Sold is always sold", () => {
  assert.equal(captureIsSold("SOLD", {}), true);
});
test("still up on a real marketplace: not decided here", () => {
  assert.equal(captureIsSold("LISTED", legs({ eBay: "SOLD", Mercari: "LISTED" })), false);
});
test("relisted on eBay after a return", () => {
  assert.equal(captureIsSold("LISTED", legs({ eBay: "LISTED", Etsy: "LISTED", Poshmark: "DELISTED" })), false);
});
test("taken down everywhere but never sold", () => {
  assert.equal(captureIsSold("LISTED", legs({ eBay: "DELISTED", Etsy: "LISTED" })), false);
});
test("an old Etsy sale alone doesn't count", () => {
  assert.equal(captureIsSold("LISTED", legs({ Etsy: "SOLD", eBay: "DELISTED" })), false);
});
