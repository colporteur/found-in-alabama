// Run: npx tsx --test lib/gift/mail-core.test.mts
// Every name and address below is made up.
import test from "node:test";
import assert from "node:assert/strict";
import { buyerMail, deliveryLine, giftSmallPrint, recipientMail, type GiftMailCard } from "./mail-core";

const card: GiftMailCard = {
  code: "GIFT7K3QX9BM2TRW",
  site: "tes",
  amountCents: 5000,
  recipientName: "Pat Example",
  recipientEmail: "pat@example.org",
  fromName: "Lee Sample",
  message: "Merry Christmas <3",
  delivery: "email",
  mailTo: null,
  sendOn: null,
  expiresAt: "2031-12-14T19:00:00.000Z",
};

test("the recipient gets the full code, the amount and the fine print", () => {
  const m = recipientMail(card);
  assert.equal(m.subject, "Lee Sample sent you a $50.00 gift certificate to The Ephemeral State");
  for (const body of [m.text, m.html]) {
    assert.ok(body.includes("GIFT-7K3Q-X9BM-2TRW"));
    assert.ok(body.includes("$50.00"));
    assert.ok(body.includes("December 14, 2031"));
    assert.ok(body.includes("foundinalabama.com"));
    assert.ok(body.includes("revelryandreverence.com"));
    assert.ok(body.includes("Not valid on eBay"));
  }
  // What a customer typed is escaped in the HTML.
  assert.ok(m.html.includes("Merry Christmas &lt;3"));
  assert.ok(!m.html.includes("Merry Christmas <3"));
});

test("the buyer never sees the full code", () => {
  const m = buyerMail([card], "Lee Sample");
  assert.equal(m.subject, "Your gift certificate was sent to Pat Example");
  for (const body of [m.text, m.html]) {
    assert.ok(body.includes("GIFT-••••-••••-2TRW"));
    assert.ok(!body.includes("7K3Q"));
    assert.ok(!body.includes("X9BM"));
    assert.ok(body.includes("pat@example.org"));
    assert.ok(body.includes("$50.00"));
  }
});

test("the buyer's note says how each certificate travels", () => {
  assert.equal(deliveryLine(card), "It was emailed to Pat Example (pat@example.org).");
  assert.equal(deliveryLine({ ...card, sendOn: "2026-12-25" }), "It will be emailed to Pat Example (pat@example.org) on December 25, 2026.");
  assert.equal(
    deliveryLine({ ...card, delivery: "mail", recipientEmail: null, mailTo: { name: "Pat Example", line1: "12 Sample St", line2: null, city: "Ashland", state: "AL", zip: "36251" } }),
    "We'll print it and mail it to Pat Example at 12 Sample St, Ashland, AL, 36251, usually the next business day."
  );
  assert.equal(buyerMail([{ ...card, sendOn: "2026-12-25" }], null).subject, "Your gift certificate for Pat Example is scheduled");
  assert.equal(buyerMail([card, { ...card, code: "GIFTAAAABBBBCCCC" }], null).subject, "Your 2 gift certificates from The Ephemeral State");
});

test("the fine print names the store it was bought on first", () => {
  const s = giftSmallPrint({ site: "rnr", expiresAt: null });
  assert.ok(s.startsWith("Good for merchandise and shipping at revelryandreverence.com, and also at our other shops: Found in Alabama (foundinalabama.com) and The Ephemeral State (theephemeralstate.com)."));
  assert.ok(s.includes("No fees, ever."));
});
