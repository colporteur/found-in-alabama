// Run: npx tsx --test lib/comms/site-mail-core.test.mts
// Every address and message below is made up.
import test from "node:test";
import assert from "node:assert/strict";
import { headersOf, mailBody, mailThreadKey, replyLink, senderKind, siteVenue } from "./site-mail-core";

const raw = (headers: string) => Buffer.from(`${headers}\r\n\r\nBody text\r\nList-Unsubscribe: not-a-header`).toString("base64");
const OWN = new Set(["todd.example@gmail.com"]);
const kind = (from: string | null, headers = "From: x") => senderKind({ from, headers: headersOf(raw(headers)), own: OWN });

test("which shop an address belongs to", () => {
  assert.equal(siteVenue("toddnh@TheEphemeralState.com"), "tes");
  assert.equal(siteVenue("todd@foundinalabama.com"), "fia");
  assert.equal(siteVenue("Buying@RevelryAndReverence.com"), "rnr");
  assert.equal(siteVenue(null), "fia");
});

test("headers: folded lines joined, body ignored, bad input survives", () => {
  const h = headersOf(raw("From: Pat <pat@example.org>\r\nSubject: A long\r\n subject line\r\nList-Id: <news.example.org>"));
  assert.deepEqual([h.subject, h["list-id"], h["list-unsubscribe"]], ["A long subject line", "<news.example.org>", undefined]);
  assert.deepEqual(headersOf(null), {});
  assert.deepEqual(headersOf("%%%not base64%%%"), {});
});

test("a person, a machine, or Todd himself", () => {
  assert.equal(kind("pat@example.org"), "person");
  assert.equal(kind("info@smalltownmuseum.example"), "person");
  assert.equal(kind("support@some-shop.example"), "person");
  assert.equal(kind("Todd.Example@gmail.com"), "own");
  assert.equal(kind("orders@theephemeralstate.com"), "own");
  assert.equal(kind("orders@revelryandreverence.com"), "own");
  assert.equal(kind("no-reply@some-shop.example"), "automated");
  assert.equal(kind("notifications+abc@some-shop.example"), "automated");
  assert.equal(kind("receipts@stripe.com"), "automated");
  assert.equal(kind("hello@mail.vercel.com"), "automated");
  assert.equal(kind("pat@example.org", "From: x\r\nList-Unsubscribe: <mailto:u@example.org>"), "automated");
  assert.equal(kind("pat@example.org", "From: x\r\nAuto-Submitted: auto-replied"), "automated");
  assert.equal(kind("pat@example.org", "From: x\r\nAuto-Submitted: no"), "person");
  assert.equal(kind("pat@example.org", "From: x\r\nPrecedence: bulk"), "automated");
  assert.equal(kind(null), "automated");
  assert.equal(kind("not an address"), "automated");
});

test("what they wrote, without the quoted thread", () => {
  assert.equal(mailBody("Hi Todd,\r\n\r\nDo you have more of these?\r\n\r\nOn Mon, Nov 30, 2026 at 9:02 AM Todd <todd@foundinalabama.com> wrote:\r\n> Thanks for your order\r\n> Todd"), "Hi Todd,\n\nDo you have more of these?");
  assert.equal(mailBody("Is this still available?\n\nSent from my iPhone"), "Is this still available?");
  assert.equal(mailBody("Yes please.\n\n> earlier line\n>\n> another"), "Yes please.");
  assert.equal(mailBody("Reply\n\n-----Original Message-----\nFrom: someone"), "Reply");
  // A quote mark in the middle of their own text stays.
  assert.equal(mailBody("You said:\n> ships Monday\nDid it?"), "You said:\n> ships Monday\nDid it?");
  // Nothing but a quote: keep it all rather than show an empty message.
  assert.equal(mailBody("> only quoted"), "> only quoted");
  assert.equal(mailBody(null), "");
  assert.equal(mailBody("x".repeat(9000)).length, 8000);
});

test("thread key and reply link", () => {
  assert.equal(mailThreadKey(" Todd@FoundInAlabama.com", "Pat@Example.org "), "mail|todd@foundinalabama.com|pat@example.org");
  assert.equal(replyLink("pat@example.org", "Postcard question & more"), "mailto:pat@example.org?subject=Re%3A%20Postcard%20question%20%26%20more");
  assert.equal(replyLink("pat@example.org", "RE: Order"), "mailto:pat@example.org?subject=RE%3A%20Order");
  assert.equal(replyLink("pat+tag@example.org", null), "mailto:pat%2Btag@example.org");
});
