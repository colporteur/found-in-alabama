// Run: npx tsx --test lib/buying/core.test.mts
// Every name, address and description below is made up.
import test from "node:test";
import assert from "node:assert/strict";
import { alertMail, askingText, caseTitle, cleanBuySettings, cleanSubmission, confirmMail, isPossibleSpam, looksAutomated, parseMoney, replyProblem, shipEstimate, summaryText, withSiteNotes } from "./core";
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

test("site notes: how they found us, and possible spam is labelled, not lost", () => {
  const r = cleanSubmission(tes);
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.equal(withSiteNotes("A box of cards", {}), "A box of cards");
  assert.equal(withSiteNotes("A box of cards", { foundVia: "made up" }), "A box of cards");
  const ai = { ...r.value, description: withSiteNotes(r.value.description, { foundVia: "ai" }) };
  assert.match(summaryText(ai, 1), /Found us through: An AI assistant/);
  assert.equal(isPossibleSpam(ai), false);
  assert.match(caseTitle(ai), /^\$1250\.00 · About 400/);
  const odd = { ...r.value, description: withSiteNotes(r.value.description, { foundVia: "ai", suspicious: true }) };
  assert.equal(isPossibleSpam(odd), true);
  assert.match(caseTitle(odd), /^Possible spam · \$1250\.00 · About 400/);
  assert.match(alertMail(odd, [], "https://x.example").subject, /Possible spam/);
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
  assert.deepEqual(cleanBuySettings(null), { fia: { on: true }, tes: { on: true }, rnr: { on: true } });
  assert.deepEqual(cleanBuySettings({ tes: { on: false } }), { fia: { on: true }, tes: { on: false }, rnr: { on: true } });
  assert.deepEqual(cleanBuySettings({ fia: { on: "no" } }, { fia: { on: false }, tes: { on: true }, rnr: { on: true } }), { fia: { on: false }, tes: { on: true }, rnr: { on: true } });
  // Settings saved before Revelry & Reverence had a form keep working.
  assert.deepEqual(cleanBuySettings({ fia: { on: true }, tes: { on: false }, rnr: { on: false } }), { fia: { on: true }, tes: { on: false }, rnr: { on: false } });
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

test("shipping estimate from the rate tables", () => {
  const rates = { ground: [{ maxOz: 32, price: 9.95 }, { maxOz: 16, price: 7.65 }, { maxOz: 160, price: 16.8 }], media: [{ maxOz: 16, price: 4.39 }, { maxOz: 32, price: 5.13 }, { maxOz: 48, price: 5.86 }] };
  assert.equal(shipEstimate("1", "ground", rates), "7.65");
  assert.equal(shipEstimate("1.5", "ground", rates), "9.95");
  assert.equal(shipEstimate("10.0", "ground", rates), "16.80");
  assert.equal(shipEstimate("10.1", "ground", rates), null); // heavier than the table goes
  // Media Mail: any fraction of a pound counts as the next pound.
  assert.equal(shipEstimate("0.3", "media", rates), "4.39");
  assert.equal(shipEstimate("1.0", "media", rates), "4.39");
  assert.equal(shipEstimate("1.1", "media", rates), "5.13");
  assert.equal(shipEstimate("2.5", "media", rates), "5.86");
  // Where the table skips pounds, the ones between are pro rata (real 2026 rows: 10 lb $11.02, 15 lb $14.71; 12 lb is $12.50).
  const wide = { ground: [{ maxOz: 160, price: 16.8 }, { maxOz: 240, price: 21.15 }], media: [{ maxOz: 160, price: 11.02 }, { maxOz: 240, price: 14.71 }] };
  assert.equal(shipEstimate("12", "media", wide), "12.50");
  assert.equal(shipEstimate("15", "media", wide), "14.71");
  assert.equal(shipEstimate("12", "ground", wide), "21.15"); // Ground Advantage keeps the next row up
  assert.equal(shipEstimate("", "ground", rates), null);
  assert.equal(shipEstimate("0", "ground", rates), null);
  assert.equal(shipEstimate("5", null, rates), null);
  assert.equal(shipEstimate("5", "ground", null), null);
});

test("the mail service is kept only with a weight, and only on TES", () => {
  const a = cleanSubmission({ ...tes, shipService: "media" });
  assert.ok(a.ok && a.value.shipService === "media" && a.value.shipEstimate === null);
  const b = cleanSubmission({ ...tes, estWeightLb: "", shipService: "media" });
  assert.ok(b.ok && b.value.shipService === null);
  const c = cleanSubmission({ ...tes, shipService: "pigeon" });
  assert.ok(c.ok && c.value.shipService === null);
  const d = cleanSubmission({ ...fia, shipService: "media" });
  assert.ok(d.ok && d.value.shipService === null);
  if (a.ok) assert.match(summaryText({ ...a.value, shipEstimate: "14.71" }, 2), /Shipping estimate: about \$14\.71 by USPS Media Mail/);
});

test("Revelry & Reverence: the form asks what Found in Alabama's asks", () => {
  const rnr = { site: "rnr", name: "Pat Example", email: "pat@example.org", description: "About 300 LPs from my father's collection, mostly gospel quartets.", wantsOffer: true, owns: true, city: "Anniston", state: "AL", handover: "pickup" };
  const c = cleanSubmission(rnr);
  assert.equal(c.ok, true);
  if (c.ok) {
    assert.equal(c.value.site, "rnr");
    assert.equal(c.value.handover, "pickup");
    assert.equal(c.value.estWeightLb, null);
  }
  const noHandover = cleanSubmission({ ...rnr, handover: "" });
  assert.equal(noHandover.ok, false);
  if (!noHandover.ok) assert.equal(noHandover.field, "handover");
  assert.equal(cleanSubmission({ ...rnr, site: "elsewhere" }).ok, false);
});
