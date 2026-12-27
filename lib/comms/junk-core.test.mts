// Run: npx tsx --test lib/comms/junk-core.test.mts
// Real notice wording; every handle, title, number and amount is INVENTED.
import test from "node:test";
import assert from "node:assert/strict";
import { findRule, isProtected, matches, patternFrom, patternProblem, tidyPattern } from "./junk-core";

const learned = (s: string, next: string) => matches(patternFrom(s), next);

test("one press covers the same notice next time", () => {
  assert.equal(patternFrom("Your sales were delivered"), "your sales were delivered");
  assert.ok(learned("You had high item not received rates in Dec 2026", "You had high item not received rates in Jan 2027"));
  assert.ok(learned("30% price drop on \"The Thing Chri...\". Now $27.93.", "5% price drop on \"Other\". Now $6."));
  assert.ok(learned("colporteur, your weekly shop stats are in 📊", "colporteur, your weekly shop stats are in"));
  assert.ok(learned("Todd, let’s improve your seller performance", "Todd, let's improve your seller performance"));
  assert.ok(learned("December: See how alabamacollects performed + new opportunities", "January: See how alabamacollects performed + new opportunities"));
  assert.ok(learned("Happy shopping! You’ve got $10 in credits*", "Happy shopping! You've got $5 in credits*"));
});

test("and not different ones", () => {
  assert.ok(!learned("Your sales were delivered", "Your sale was canceled"));
  assert.ok(!learned("We hid some of your listings: Jewelry policy", "We hid some of your listings: Protecting minors policy"));
  assert.ok(!learned("@buyer_one gave you a 5-star rating", "@buyer_two gave you a 1-star rating"));
  assert.ok(learned("@buyer_one gave you a 5-star rating", "@buyer_two gave you a 5-star rating"));
});

test("deadlines, money and buyers' words are never filtered", () => {
  for (const s of [
    "Your buyer opened an item not received request: Request 5390000001",
    "Reminder, please resolve this item not received request by Dec 1, 2026: Request 5390000001",
    "You’ve got a new return request 5330000001",
    "Return 5330000001: Return request is still open",
    "Case # 5390000001: Buyer contacted Customer Service",
    "Case #5390000001: Your case is on hold",
    "Your funds are on hold due to a case",
    "Action required: Update your listing with an FCC ID",
    "A buyer wants to cancel an order",
    "💬 New message: Old Postcard",
    "💬 New offer on Old Postcard...: $37.00",
    "Return 5330000001: You have a message",
    "buyer_one sent you a message: Request 5390000001",
  ]) {
    assert.ok(isProtected(s), s);
    assert.ok(patternProblem(patternFrom(s)), s);
    // Even a filter that slipped through can't touch it.
    assert.equal(findRule([{ id: "1", venue: "ebay", sender: "", pattern: "*" }], { venue: "ebay", sender: null, subject: s }), null, s);
  }
  for (const s of ["You had high item not received rates in Dec 2026", "Your sales were delivered", "New sign-in to your account.", "Meet Shipping Protection Plus+ †"]) {
    assert.ok(!isProtected(s), s);
    assert.equal(patternProblem(patternFrom(s)), null, s);
  }
});

test("loose patterns are refused", () => {
  for (const p of ["*", "your *", "* sale", "* * *", "you have *"]) assert.ok(patternProblem(p), p);
  assert.equal(patternProblem("thank you for shipping *"), null);
  assert.equal(tidyPattern(" Thank You for shipping  * * "), "thank you for shipping *");
});

test("matching covers the whole subject, in order", () => {
  assert.ok(matches("a*b*c", "a1b2c"));
  assert.ok(!matches("a*b*c", "a1c2b"));
  assert.ok(!matches("ab*ba", "aba"));
  assert.ok(!matches("thank you for shipping *", "please thank you for shipping x"));
});

test("a filter is tied to its marketplace and sender", () => {
  const rules = [{ id: "1", venue: "depop", sender: "you@alerts.depop.com", pattern: "your sales were delivered" }];
  const n = { venue: "depop", sender: "You@alerts.depop.com", subject: "Your sales were delivered" };
  assert.equal(findRule(rules, n)?.id, "1");
  assert.equal(findRule(rules, { ...n, sender: "noreply@alerts.depop.com" }), null);
  assert.equal(findRule(rules, { ...n, venue: "mercari" }), null);
});
