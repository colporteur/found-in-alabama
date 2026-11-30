// Run: npx tsx --test lib/comms/email-core.test.mts
// Invented handles, ids and titles only — this repo is public.
import test from "node:test";
import assert from "node:assert/strict";
import { classifyNotification as c } from "./classify";
import { bodyFor, caseKindFor, dueAtFor, mercariChatText, openUrlFrom, threadKey } from "./email-core";

const k = (from: string, subject: string, text = "") => c({ from, subject, text })!;

test("thread keys keep one buyer + item on one case", () => {
  const a = k("no-reply@hello.us.mercari.com", "You've got a chat message for Some DVD Lot.", "Profile image pat_example <q>hi</q>");
  const b = k("no-reply@hello.us.mercari.com", "You’ve got a chat message for Some DVD Lot.", "Profile image pat_example <q>still there</q>");
  assert.equal(threadKey(a, "e1"), threadKey(b, "e2"));
  const offer = k("no-reply@hello.us.mercari.com", "You've received an offer for Old Postcard.");
  const nag = k("no-reply@hello.us.mercari.com", "Accept or counter $8.91 for Old Postcard, ends in 6 hours.");
  assert.equal(threadKey(offer, "e3"), threadKey(nag, "e4"));
  const pm = k("support@poshmark.com", "New message from @pat_example", "Order Number 0123456789abcdef01234567");
  assert.equal(threadKey(pm, "e5"), "order|0123456789abcdef01234567");
  const d1 = k("account@alerts.depop.com", "@pat_example made you an offer");
  const d2 = k("account@alerts.depop.com", "@pat_example has sent you a counter offer");
  assert.equal(threadKey(d1, "e6"), threadKey(d2, "e7"));
  assert.equal(threadKey(k("noreply@alerts.depop.com", "We've removed your listing"), "e8"), "mail|e8");
});

test("open link: the main button, with Poshmark's redirect unwrapped", () => {
  const posh = `<a href="https://poshmark.com/privacy">Privacy</a><a class="party_cta" href="https://poshmark.com/wa_rd?rd_url=%2Foffers%2F0123456789abcdef01234567&amp;t_med=email&amp;msk_em=x%2A%40example.com"><!--[if mso]>&nbsp;<![endif]-->Respond Now</a>`;
  assert.equal(openUrlFrom("poshmark", posh), "https://poshmark.com/offers/0123456789abcdef01234567");
  const posh2 = `<a href="https://poshmark.com/wa_rd?rd_url=%2Forder%2Fsales%2F0123456789abcdef01234567%3FpageName%3DORDER_DETAILS&amp;t=1">View Message</a>`;
  assert.equal(openUrlFrom("poshmark", posh2), "https://poshmark.com/order/sales/0123456789abcdef01234567");
  assert.equal(openUrlFrom("depop", `<a href="https://email.depop.com/c/abc">See offer</a>`), "https://email.depop.com/c/abc");
  assert.equal(openUrlFrom("mercari", `<a href="http://insecure.example/x">Respond</a>`), null);
  assert.equal(openUrlFrom("mercari", `<a href="https://x.example/unsub">Unsubscribe</a>`), null);
});

test("bodies, kinds and offer clocks", () => {
  assert.equal(mercariChatText(`<q>Would you take &#39;$10&#39;?</q>`, null), "Would you take '$10'?");
  const chat = k("no-reply@hello.us.mercari.com", "You've got a chat message for X.");
  assert.equal(bodyFor(chat, { subject: null, text: "Profile image pat <q>is it available</q>", html: null }), "is it available");
  const po = k("info@poshmark.com", "New buyer offer on Old Postcard from @pat_example", "Listing Price $15 New Offer $10");
  assert.equal(bodyFor(po, { subject: null, text: "Listing Price $15 New Offer $10", html: null }), "Offer of $10, listed at $15, on Old Postcard.");
  assert.match(bodyFor(k("support@poshmark.com", "New message from @pat_example"), { subject: null, text: null, html: null }), /doesn't include the message text/);
  const at = new Date("2026-11-29T12:00:00Z");
  assert.equal(dueAtFor(k("account@alerts.depop.com", "@p made you an offer", "You have 24 hours"), at)!.toISOString(), "2026-11-30T12:00:00.000Z");
  assert.equal(dueAtFor(k("no-reply@hello.us.mercari.com", "Accept or counter $8.91 for X, ends in 6 hours."), at)!.toISOString(), "2026-11-29T18:00:00.000Z");
  assert.equal(dueAtFor(chat, at), null);
  assert.equal(caseKindFor(po), "offer");
  assert.equal(caseKindFor(k("support@poshmark.com", "Something new")), "other");
});
