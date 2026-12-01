// Run: npx tsx --test lib/buying/estimate-core.test.mts
import test from "node:test";
import assert from "node:assert/strict";
import { checkEstimate, cleanBreakdown, cleanBuyRange, estimateGuidance, type EstimateInput } from "./estimate-core";

const range = { minPct: 15, maxPct: 30 };
const summary = "About 400 postcards, mostly common views, with a dozen real photo cards worth listing singly.";
const est = (over: Partial<EstimateInput> = {}): EstimateInput => ({ resaleLow: 400, resaleHigh: 600, confidence: "medium", recommendation: "counter", buyPrice: 100, summary, breakdown: [], ...over });
const ctx = (asking: number | null, shippingTodd = 0) => ({ asking, shippingTodd, range });

test("a counter inside the range", () => {
  const r = checkEstimate(est(), ctx(250));
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.equal(r.value.buyPrice, 100);
  assert.equal(r.value.allIn, 100);
  assert.equal(r.value.pctOfMid, 20);
  assert.equal(r.value.ceiling, 180);
  assert.deepEqual(r.value.notes, []);
});

test("nothing above the top of the range, postage included", () => {
  assert.ok(checkEstimate(est({ buyPrice: 180 }), ctx(250)).ok);
  const over = checkEstimate(est({ buyPrice: 181 }), ctx(250));
  assert.ok(!over.ok && /above the top of Todd's range/.test(over.error));
  const withShip = checkEstimate(est({ buyPrice: 170 }), ctx(250, 14.71));
  assert.ok(!withShip.ok && /postage/.test(withShip.error));
  const fits = checkEstimate(est({ buyPrice: 160 }), ctx(250, 14.71));
  assert.ok(fits.ok && fits.value.allIn === 174.71 && fits.value.notes.some((n) => /postage/.test(n)));
});

test("accept takes the asking price, never more, and only when it fits", () => {
  const r = checkEstimate(est({ recommendation: "accept", buyPrice: 999 }), ctx(120));
  assert.ok(r.ok && r.value.buyPrice === 120);
  const tooDear = checkEstimate(est({ recommendation: "accept" }), ctx(250));
  assert.ok(!tooDear.ok && /too high to accept/.test(tooDear.error));
  const noAsk = checkEstimate(est({ recommendation: "accept" }), ctx(null));
  assert.ok(!noAsk.ok && /no asking price/.test(noAsk.error));
});

test("a counter must be below what was asked, and needs a figure", () => {
  assert.ok(!checkEstimate(est({ buyPrice: 120 }), ctx(120)).ok);
  assert.ok(!checkEstimate(est({ buyPrice: null }), ctx(250)).ok);
  assert.ok(checkEstimate(est({ buyPrice: 100 }), ctx(null)).ok);
});

test("pass and needs-a-look carry no price", () => {
  for (const recommendation of ["decline", "needs_look"] as const) {
    const r = checkEstimate(est({ recommendation, buyPrice: 100 }), ctx(250));
    assert.ok(r.ok && r.value.buyPrice === null && r.value.allIn === null && r.value.pctOfMid === null);
  }
});

test("notes: below the range, low confidence", () => {
  const low = checkEstimate(est({ buyPrice: 40 }), ctx(250));
  assert.ok(low.ok && low.value.notes.some((n) => /below Todd's usual range/.test(n)));
  const cheap = checkEstimate(est({ recommendation: "accept" }), ctx(30));
  assert.ok(cheap.ok && cheap.value.notes.some((n) => /asking less/.test(n)));
  const unsure = checkEstimate(est({ confidence: "low" }), ctx(250));
  assert.ok(unsure.ok && unsure.value.notes.some((n) => /rough guide/.test(n)));
});

test("bad figures and thin reasoning are refused", () => {
  assert.ok(!checkEstimate(est({ resaleLow: 0 }), ctx(250)).ok);
  assert.ok(!checkEstimate(est({ resaleLow: 700 }), ctx(250)).ok);
  assert.ok(!checkEstimate(est({ summary: "Looks fine." }), ctx(250)).ok);
  assert.ok(!checkEstimate(est({ resaleHigh: 9_000_000 }), ctx(250)).ok);
});

test("the range", () => {
  assert.deepEqual(cleanBuyRange(null), { minPct: 15, maxPct: 30 });
  assert.deepEqual(cleanBuyRange({ minPct: "20", maxPct: 35 }), { minPct: 20, maxPct: 35 });
  assert.deepEqual(cleanBuyRange({ minPct: 40, maxPct: 25 }), { minPct: 25, maxPct: 40 });
  assert.deepEqual(cleanBuyRange({ minPct: "lots", maxPct: 0 }), { minPct: 15, maxPct: 30 });
  const g = estimateGuidance({ minPct: 20, maxPct: 35 });
  assert.match(g, /20% to 35%/);
  assert.match(g, /Todd only/);
});

test("breakdown rows", () => {
  assert.deepEqual(cleanBreakdown([{ what: "Real photo postcards", count: "12", low: 120, high: 240, note: "small-town views" }, { what: "", low: 1, high: 2 }, { what: "Junk", low: 5, high: 2 }, "x"]), [{ what: "Real photo postcards", count: 12, low: 120, high: 240, note: "small-town views" }]);
  assert.deepEqual(cleanBreakdown("no"), []);
});
