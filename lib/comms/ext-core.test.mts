// Run: npx tsx --test lib/comms/ext-core.test.mts
// All names and messages here are invented.
import test from "node:test";
import assert from "node:assert/strict";
import { centralToDate, cleanListItems, cleanThread, listSig, messageIds, orderTimes, parseVenueTime, planOpens, queueProblem, replyLimit, safeUrl, type ExtListItem, type KnownCase } from "./ext-core";

const NOW = new Date("2026-11-30T18:00:00Z"); // noon Central, standard time
const HEX = "a".repeat(64);
const PID = "0123456789abcdef01234567";

test("central wall-clock to an instant, both sides of daylight saving", () => {
  assert.equal(centralToDate(2026, 11, 30, 12, 0).toISOString(), "2026-11-30T18:00:00.000Z");
  assert.equal(centralToDate(2026, 7, 4, 9, 30).toISOString(), "2026-07-04T14:30:00.000Z");
});

test("venue time texts", () => {
  assert.equal(parseVenueTime("depop", "28/11/2026", null, NOW)!.toISOString(), "2026-11-28T18:00:00.000Z");
  assert.equal(parseVenueTime("depop", "2:12 PM", "4 Oct 2026 2:12 PM", NOW)!.toISOString(), "2026-10-04T19:12:00.000Z");
  assert.equal(parseVenueTime("whatnot", "11/2/26", null, NOW)!.toISOString(), "2026-11-02T18:00:00.000Z");
  assert.equal(parseVenueTime("whatnot", "", "Nov 2, 7:26 AM", NOW)!.toISOString(), "2026-11-02T13:26:00.000Z");
  assert.equal(parseVenueTime("poshmark", "2 days ago", null, NOW)!.toISOString(), "2026-11-28T18:00:00.000Z");
  assert.equal(parseVenueTime("poshmark", "3 hours ago", null, NOW)!.toISOString(), "2026-11-30T15:00:00.000Z");
  assert.equal(parseVenueTime("poshmark", "Nov 21", null, NOW)!.toISOString(), "2026-11-21T18:00:00.000Z");
  // No year, and the date hasn't come round yet this year: last year's.
  assert.equal(parseVenueTime("poshmark", "Dec 20", null, NOW)!.getUTCFullYear(), 2025);
  assert.equal(parseVenueTime("depop", "9:05 AM", "Today 9:05 AM", NOW)!.toISOString(), "2026-11-30T15:05:00.000Z");
  assert.equal(parseVenueTime("depop", "", "", NOW), null);
  assert.equal(parseVenueTime("depop", "soon", null, NOW), null);
});

test("only the venue's own links and well-formed keys are kept", () => {
  assert.equal(safeUrl("depop", "https://www.depop.com/messages/abc/"), "https://www.depop.com/messages/abc/");
  assert.equal(safeUrl("depop", "https://evil.example/www.depop.com/"), null);
  assert.equal(safeUrl("poshmark", "javascript:alert(1)"), null);
  const items = cleanListItems("depop", [
    { key: `dm|${HEX}`, user: "buyer_one", preview: "Is this still available?", timeText: "28/11/2026", url: `https://www.depop.com/messages/${HEX}/` },
    { key: "dm|x y z", user: "bad key", preview: "", timeText: "", url: `https://www.depop.com/messages/${HEX}/` },
    { key: `dm|${HEX}`, user: "elsewhere", preview: "", timeText: "", url: "https://example.com/" },
    "junk",
  ]);
  assert.equal(items.length, 1);
  assert.equal(items[0].user, "buyer_one");
  assert.equal(cleanListItems("poshmark", [{ key: `pm|l|${PID}|Buyer.Two`, user: "Buyer.Two", preview: "hi", timeText: "Nov 21", url: `https://poshmark.com/listing/x-${PID}`, isMessage: true, refType: "listing", refId: PID }])[0].key, `pm|l|${PID}|buyer.two`);
});

test("a thread keeps only in/out messages with text", () => {
  const t = cleanThread("whatnot", { key: "dm|buyer3", user: "buyer3", url: "https://www.whatnot.com/dashboard/inbox", messages: [{ dir: "in", body: " Hello " }, { dir: "sideways", body: "x" }, { dir: "out", body: "" }, { dir: "out", body: "Sure" }] })!;
  assert.deepEqual(t.messages.map((m) => `${m.dir}:${m.body}`), ["in:Hello", "out:Sure"]);
  assert.equal(cleanThread("whatnot", { key: "nope", user: "x", messages: [] }), null);
});

test("message ids are the same on every read, and count exact repeats", () => {
  const a = messageIds([{ dir: "in", body: "Thanks!" }, { dir: "out", body: "You're welcome" }, { dir: "in", body: "thanks!  " }]);
  const b = messageIds([{ dir: "in", body: "Thanks!" }, { dir: "out", body: "You're welcome" }, { dir: "in", body: "thanks!" }, { dir: "in", body: "One more thing" }]);
  assert.deepEqual(a, b.slice(0, 3));
  assert.notEqual(a[0], a[2]);
  assert.match(a[2], /:2$/);
  // Direction is part of it: the same words from each side are two messages.
  assert.notEqual(messageIds([{ dir: "in", body: "ok" }])[0], messageIds([{ dir: "out", body: "ok" }])[0]);
});

const item = (key: string, preview: string, timeText: string): ExtListItem => ({ key, user: "u", preview, timeText, url: "https://www.depop.com/messages/x/" });

test("which conversations to open", () => {
  const known = new Map<string, KnownCase>();
  const same = item("dm|same", "All good", "28/11/2026");
  known.set("dm|same", { state: "waiting", sig: listSig("depop", same), checkedAt: NOW });
  known.set("dm|changed", { state: "waiting", sig: "old", checkedAt: NOW });
  const open = planOpens("depop", [same, item("dm|changed", "Did it ship?", "29/11/2026"), item("dm|new", "Hi", "30/11/2026"), item("dm|ancient", "Hi", "01/02/2026")], known, NOW);
  assert.deepEqual(open, ["dm|new", "dm|changed"]);
});

test("Poshmark: a case still waiting on Todd is re-read every half hour", () => {
  const it = { ...item(`pm|b|${PID}`, "Can you do $10?", "2 days ago"), url: "https://poshmark.com/bundles/x" };
  const sig = listSig("poshmark", it);
  assert.equal(sig, listSig("poshmark", { ...it, timeText: "3 days ago" }), "relative times don't count as a change");
  const k = (state: string, mins: number) => new Map<string, KnownCase>([[it.key, { state, sig, checkedAt: new Date(NOW.getTime() - mins * 60_000) }]]);
  assert.deepEqual(planOpens("poshmark", [it], k("needs_reply", 45), NOW), [it.key]);
  assert.deepEqual(planOpens("poshmark", [it], k("needs_reply", 5), NOW), []);
  assert.deepEqual(planOpens("poshmark", [it], k("waiting", 45), NOW), []);
});

test("no more than the cap, newest first", () => {
  const items = Array.from({ length: 10 }, (_, i) => item(`dm|n${i}`, "x", `${10 + i}/11/2026`));
  const open = planOpens("depop", items, new Map(), NOW, 6);
  assert.equal(open.length, 6);
  assert.equal(open[0], "dm|n9");
});

test("new messages never land before the one above them", () => {
  const msgs = [
    { dir: "in" as const, body: "Is it lined?", timeText: "2 days ago" },
    { dir: "out" as const, body: "@buyer It is.", timeText: "2 days ago" },
    { dir: "in" as const, body: "Great, will you take $15?", timeText: "2 days ago" },
  ];
  const times = orderTimes(msgs, [null, null, null], "poshmark", NOW);
  assert.ok(times[0] < times[1] && times[1] < times[2]);
  // A stored message keeps its time; the new one after it follows it.
  const kept = new Date("2026-11-29T10:00:00Z");
  const t2 = orderTimes(msgs.slice(0, 2), [kept, null], "poshmark", NOW);
  assert.equal(t2[0].getTime(), kept.getTime());
  assert.ok(t2[1] > kept && t2[1] <= NOW);
});

test("what can be queued for the desk", () => {
  assert.equal(queueProblem("depop", "message", "Yes, it ships tomorrow."), null);
  assert.equal(queueProblem("poshmark", "comment", "Thanks for asking!"), null);
  assert.match(queueProblem("ebay", "message", "hi")!, /eBay/);
  assert.match(queueProblem("hip", "message", "hi")!, /no desk sender/);
  assert.match(queueProblem("depop", "offer", "hi")!, /Only buyer messages/);
  assert.match(queueProblem("depop", "message", "  ")!, /empty/);
  assert.match(queueProblem("poshmark", "comment", "x".repeat(replyLimit("poshmark") + 1))!, /limit/);
  assert.match(queueProblem("depop", "message", "Call me at 256-555-0100")!, /phone/);
  assert.match(queueProblem("depop", "message", "write to me@example.com")!, /email/);
});
