// Run: npx tsx --test lib/buying/core.test.mts
// Every name, address and description below is made up.
import test from "node:test";
import assert from "node:assert/strict";
import { alertMail, askingText, caseTitle, cleanBuySettings, cleanSubmission, confirmMail, looksAutomated, parseMoney, replyProblem, summaryText } from "./core";
import { tokenOk, uploadToken } from "./token";

const tes = { site: "tes", name: "Pat Example", email: "Pat@Example.org", description: "About 400 postcards from my aunt's albums, mostly 1910s views.", askingPrice: "$1,250", owns: true, shippingIncluded: true, estWeightLb: "12", payPref: "check", zip: "36266" };
const fia = { site: "fia", name: "Lee Sample", email: "lee@example.com", description: "Four boxes of Alabama history books and a few yearbooks.", wantsOffer: true, owns: true, handover: "pickup", city: "Ashland" };

test("money", () => {
  assert.equal(parseMoney("$1,250"), "1250.00");
  assert.equal(parseMoney("40.5"), "40.50");
  assert.equal(parseMoney("0"), null);
  assert.equal(parseMoney("about 50"), null);
  assert.equal(parseMoney("12.345"), null);
});

test("a TES submission with a price", () => {
  const r = cleanSubmission(tes);
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.equal(r.value.email, "pat@example.org");
  assert.equal(r.value.askingPrice, "1250.00");
  assert.equal(r.value.wantsOffer, false);
  assert.equal(r.value.shippingIncluded, true);
  assert.equal(r.value.estWeightLb, "12.0");
  assert.equal(r.value.handover, null);
  assert.equal(askingText(r.value), "Asking $1250.00, shipping included");
});

test("the shipping tick box is recorded either way when there is a price", () => {
  const r = cleanSubmission({ ...tes, shippingIncluded: undefined });
  assert.ok(r.ok && r.value.shippingIncluded === false);
  if (r.ok) assert.equal(askingText(r.value), "Asking $1250.00, shipping not included");
});

test("an FIA submission asking for an offer", () => {
  const r = cleanSubmission(fia);
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.equal(r.value.askingPrice, null);
  assert.equal(r.value.wantsOffer, true);
  assert.equal(r.value.shippingIncluded, null);
  assert.equal(r.value.handover, "pickup");
  assert.equal(askingText(r.value), "Wants an offer");
  assert.match(caseTitle(r.value), /^Offer wanted · Four boxes/);
});

test("what is refused, and which field", () => {
  const field = (over: Record<string, unknown>, base: Record<string, unknown> = tes) => {
    const r = cleanSubmission({ ...base, ...over });
    return r.ok ? null : r.field;
  };
  assert.equal(field({ site: "other" }), "site");
  assert.equal(field({ name: " " }), "name");
  assert.equal(field({ email: "pat at example" }), "email");
  assert.equal(field({ description: "postcards" }), "description");
  assert.equal(field({ askingPrice: "", wantsOffer: false }), "askingPrice");
  assert.equal(field({ askingPrice: "a lot" }), "askingPrice");
  assert.equal(field({ owns: false }), "owns");
  assert.equal(field({ owns: "true" }), "owns");
  assert.equal(field({ zip: "3626" }), "zip");
  assert.equal(field({ estWeightLb: "heavy" }), "estWeightLb");
  assert.equal(field({ handover: undefined }, fia), "handover");
  assert.equal(field({ city: "", zip: "" }, fia), "city");
});

test("a price with no tick still counts; no price means an offer is wanted", () => {
  const r = cleanSubmission({ ...tes, askingPrice: "", wantsOffer: true });
  assert.ok(r.ok && r.value.wantsOffer && r.value.shippingIncluded === null);
});

test("bots", () => {
  assert.equal(looksAutomated({ website: "http://spam.example" }), true);
  assert.equal(looksAutomated({ elapsedMs: 300 }), true);
  assert.equal(looksAutomated({ elapsedMs: 40000 }), false);
  assert.equal(looksAutomated({}), false);
});

test("upload token", () => {
  const id = "0b8f3f0e-0000-4000-8000-000000000001";
  const t = uploadToken(id, "secret-a");
  assert.equal(tokenOk(id, t, "secret-a"), true);
  assert.equal(tokenOk(id, t, "secret-b"), false);
  assert.equal(tokenOk("0b8f3f0e-0000-4000-8000-000000000002", t, "secret-a"), false);
  assert.equal(tokenOk(id, undefined, "secret-a"), false);
});

test("the switch defaults on and keeps what it isn't told", () => {
  assert.deepEqual(cleanBuySettings(null), { fia: { on: true }, tes: { on: true } });
  assert.deepEqual(cleanBuySettings({ tes: { on: false } }), { fia: { on: true }, tes: { on: false } });
  assert.deepEqual(cleanBuySettings({ fia: { on: "no" } }, { fia: { on: false }, tes: { on: true } }), { fia: { on: false }, tes: { on: true } });
});

test("the inbox entry and the emails", () => {
  const r = cleanSubmission(tes);
  assert.ok(r.ok);
  if (!r.ok) return;
  const body = summaryText(r.value, 3);
  assert.match(body, /Asking \$1250\.00, shipping included/);
  assert.match(body, /Estimated weight: 12 lb/);
  assert.match(body, /Would like to be paid by: Check/);
  assert.match(body, /Photos: 3/);
  assert.match(body, /theirs to sell/);
  const a = alertMail({ ...r.value, description: "<b>cards</b> & more, a whole shoebox of them" }, ["https://photos.example/a.jpg", "javascript:alert(1)"], "https://www.foundinalabama.com/admin/inbox/x");
  assert.match(a.subject, /^Selling to you \(TES\): \$1250\.00/);
  assert.ok(a.html.includes("&lt;b&gt;cards&lt;/b&gt; &amp; more"));
  assert.ok(!a.html.includes("javascript:"));
  const c = confirmMail(r.value, 3);
  assert.match(c.text, /^Hi Pat,/);
  assert.match(c.text, /don't ship anything until we've agreed/);
  // The confirmation never names a figure of Todd's or promises to buy.
  assert.ok(!/\boffer of\b|\bI will buy\b|%/.test(c.text));
});

test("replies", () => {
  assert.ok(replyProblem(" "));
  assert.equal(replyProblem("Thanks, I can do $200."), null);
  assert.ok(replyProblem("x".repeat(6001)));
});
