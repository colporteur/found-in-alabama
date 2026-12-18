import assert from "node:assert/strict";
import { needsCapture } from "./capture-queue-core.ts";

const base = { captured: true, venues: 5, sinceFirstMin: 60, recapturedAfterMin: 0, sold: false };
assert.equal(needsCapture({ ...base, captured: false, venues: 0 }), true); // never read
assert.equal(needsCapture(base), false); // all five venues
assert.equal(needsCapture({ ...base, venues: 2, sinceFirstMin: 3 }), false); // too soon for a second look
assert.equal(needsCapture({ ...base, venues: 2, sinceFirstMin: 12 }), true); // second look due
assert.equal(needsCapture({ ...base, venues: 2, recapturedAfterMin: 20 }), false); // looked twice
assert.equal(needsCapture({ ...base, venues: 2, sold: true }), false); // Sold view owns it
console.log("capture-queue: ok");
