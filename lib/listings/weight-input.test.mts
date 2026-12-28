// Run: npx tsx --test lib/listings/weight-input.test.mts
import test from "node:test";
import assert from "node:assert/strict";
import { readWeight, tooHeavyForEnvelope, weightBoxes, weightText } from "./weight-input";

test("reads the lb and oz boxes", () => {
  assert.deepEqual(readWeight("", "4"), { ok: true, oz: 4 });
  assert.deepEqual(readWeight("1", ""), { ok: true, oz: 16 });
  assert.deepEqual(readWeight("1", "4"), { ok: true, oz: 20 });
  assert.deepEqual(readWeight("", " 20 "), { ok: true, oz: 20 });
  assert.deepEqual(readWeight("1.5", ""), { ok: true, oz: 24 });
  assert.deepEqual(readWeight("", ".5"), { ok: true, oz: 0.5 });
  assert.deepEqual(readWeight("", ""), { ok: true, oz: null });
});

test("refuses what isn't a weight", () => {
  for (const [lb, oz] of [["", "0"], ["", "-2"], ["", "abc"], ["x", "4"], ["1e3", ""], ["", "."], ["71", ""]])
    assert.equal(readWeight(lb, oz).ok, false, `${lb}|${oz}`);
  assert.equal(readWeight("70", "").ok, true);
});

test("shows ounces, and the boxes read back to the same weight", () => {
  assert.equal(weightText(1), "1 oz");
  assert.equal(weightText(16), "1 lb");
  assert.equal(weightText(20), "1 lb 4 oz");
  assert.equal(weightText(2.5), "2.5 oz");
  for (const v of [0.5, 1, 15.75, 16, 20, 33.3, 1120]) {
    const b = weightBoxes(v);
    assert.deepEqual(readWeight(b.lb, b.oz), { ok: true, oz: v });
  }
});

test("warns about a heavy Standard Envelope only", () => {
  assert.equal(tooHeavyForEnvelope("envelope", 4), true);
  assert.equal(tooHeavyForEnvelope("envelope", 3), false);
  assert.equal(tooHeavyForEnvelope("calculated", 40), false);
  assert.equal(tooHeavyForEnvelope("envelope", null), false);
});
