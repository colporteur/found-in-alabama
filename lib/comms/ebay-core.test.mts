// Run: npx tsx --test lib/comms/ebay-core.test.mts
// All usernames and text are invented — this repo is public.
import test from "node:test";
import assert from "node:assert/strict";
import { directionOf, otherParty, nextState, noticeNeedsAttention, previewOf, replyProblem, isStandardEnvelope, feedbackWindow } from "./ebay-core";

const S = "alabamacollects";
const d = (s: string) => new Date(s);

test("direction and buyer", () => {
  assert.equal(directionOf({ senderUsername: "AlabamaCollects" }, S), "out");
  assert.equal(directionOf({ senderUsername: "pat_example" }, S), "in");
  assert.equal(otherParty({ senderUsername: S, recipientUsername: "pat_example" }, S), "pat_example");
  assert.equal(otherParty({ senderUsername: "pat_example", recipientUsername: S }, S), "pat_example");
  assert.equal(otherParty(undefined, S), null);
});

test("state: buyer wrote last → needs reply; Todd wrote last → waiting", () => {
  assert.equal(nextState({ current: null, lastInboundAt: d("2026-11-02"), lastOutboundAt: null, resolvedAt: null }), "needs_reply");
  assert.equal(nextState({ current: "needs_reply", lastInboundAt: d("2026-11-02"), lastOutboundAt: d("2026-11-03"), resolvedAt: null }), "waiting");
  assert.equal(nextState({ current: "waiting", lastInboundAt: d("2026-11-04"), lastOutboundAt: d("2026-11-03"), resolvedAt: null }), "needs_reply");
});

test("state: resolved sticks until the buyer writes again", () => {
  assert.equal(nextState({ current: "resolved", lastInboundAt: d("2026-11-02"), lastOutboundAt: null, resolvedAt: d("2026-11-03") }), "resolved");
  assert.equal(nextState({ current: "resolved", lastInboundAt: d("2026-11-05"), lastOutboundAt: null, resolvedAt: d("2026-11-03") }), "needs_reply");
  assert.equal(nextState({ current: "resolved", lastInboundAt: d("2026-11-02"), lastOutboundAt: d("2026-11-04"), resolvedAt: d("2026-11-03") }), "resolved");
});

test("eBay notices: problems surface, routine ones don't", () => {
  for (const t of ["You've got a new return request", "Your buyer opened an item not received request", "Your funds are on hold due to a case", "Your listing was removed", "Please respond by Nov 20"]) assert.equal(noticeNeedsAttention(t), true, t);
  for (const t of ["Your item sold!", "Your invoice is ready", "This case has been closed", "Return approved", "Refund issued"]) assert.equal(noticeNeedsAttention(t), false, t);
});

test("reply checks", () => {
  assert.equal(replyProblem("  "), "The reply is empty.");
  assert.equal(replyProblem("Thanks for checking in! It shipped Nov 3."), null);
  assert.match(replyProblem("call me at 256-555-0100")!, /phone/);
  assert.match(replyProblem("write pat@example.com")!, /email/);
  assert.match(replyProblem("x".repeat(2001))!, /2000/);
  assert.equal(replyProblem("Order 12-34567-89012 shipped, tracking 9400111899223344556677."), null);
});

test("preview, envelope, feedback window", () => {
  assert.equal(previewOf("<p>hi\n there</p>"), "hi there");
  assert.equal(previewOf("x".repeat(200))!.length, 160);
  assert.equal(isStandardEnvelope("ESUS123456789"), true);
  assert.equal(isStandardEnvelope("9400111899223344556677"), false);
  const w = feedbackWindow(d("2026-11-01T00:00:00Z"), d("2026-11-21T00:00:00Z"))!;
  assert.equal(w.daysLeftAtLeast, 40);
  assert.equal(feedbackWindow(null), null);
});
