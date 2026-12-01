// Run: npx tsx --test lib/comms/ship-note-core.test.mts
// Every name, number and title below is made up.
import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_NOTE, cleanNoteSettings, fillNote, noteProblem, planNotes, shortTitle, type NoteOrder, type NoteSettings } from "./ship-note-core";

const NOW = new Date("2026-12-02T18:00:00Z");
const ago = (days: number) => new Date(NOW.getTime() - days * 86400_000);

test("settings: off by default, and turning it on starts the clock", () => {
  const fresh = cleanNoteSettings(null);
  assert.deepEqual([fresh.mode, fresh.text, fresh.maxAgeDays, fresh.since], ["off", DEFAULT_NOTE, 3, null]);
  const on = cleanNoteSettings({ mode: "review", text: "  Hello {item}  ", maxAgeDays: 40 }, fresh, NOW);
  assert.deepEqual([on.mode, on.text, on.maxAgeDays, on.since], ["review", "Hello {item}", 7, NOW.toISOString()]);
  // Changing review -> auto, or the wording, keeps the original start.
  const later = cleanNoteSettings({ mode: "auto", text: "Hi", since: "2020-01-01T00:00:00Z" }, on, new Date("2026-12-09T00:00:00Z"));
  assert.deepEqual([later.mode, later.since], ["auto", NOW.toISOString()]);
  // Off and on again starts over.
  const off = cleanNoteSettings({ mode: "off" }, later, NOW);
  assert.equal(off.since, null);
  assert.equal(cleanNoteSettings({ mode: "auto" }, off, new Date("2026-12-20T00:00:00Z")).since, "2026-12-20T00:00:00.000Z");
  // Read back from storage (no previous value in hand): the stored start is kept.
  assert.equal(cleanNoteSettings({ mode: "auto", since: "2026-12-01T00:00:00.000Z" }).since, "2026-12-01T00:00:00.000Z");
  assert.equal(cleanNoteSettings({ mode: "nonsense" }).mode, "off");
});

test("wording: the item's name, shortened, and what eBay would flag", () => {
  assert.equal(fillNote("Your {item} has shipped.", { title: "1908 Postcard  Birmingham Alabama" }), "Your 1908 Postcard Birmingham Alabama has shipped.");
  assert.equal(fillNote("Your {ITEM} shipped", { title: "Stamp", more: 2 }), "Your Stamp (and 2 more) shipped");
  assert.equal(fillNote("Your {item} shipped", { title: null }), "Your order shipped");
  const long = shortTitle("Vintage 1950s Real Photo Postcard Main Street Looking North Anniston Alabama Unposted Very Good");
  assert.ok(long.length <= 61 && long.endsWith("…") && !/\s…$/.test(long), long);
  assert.equal(noteProblem(DEFAULT_NOTE), null);
  assert.match(noteProblem("Call me at 256-555-0100")!, /phone/);
  assert.match(noteProblem("See https://example.com")!, /link/);
  assert.match(noteProblem("x".repeat(1001))!, /1000/);
  assert.match(noteProblem("  ")!, /empty/);
});

const S: NoteSettings = { mode: "review", text: DEFAULT_NOTE, maxAgeDays: 3, since: ago(10).toISOString() };
const o = (id: string, over: Partial<NoteOrder> = {}): NoteOrder => ({ orderId: id, buyer: "pat_ex", status: "shipped", shippedAt: ago(1), trackingNumber: "ESUS123456789", itemId: "111111111111", title: "Old postcard", lines: 1, buyerWrote: false, ...over });

test("who gets a note", () => {
  const plan = planNotes(
    [
      o("a"),
      o("b", { buyer: "Pat_Ex", itemId: "222222222222", lines: 2 }), // same buyer: rides along
      o("c", { buyer: "sam_s", trackingNumber: "9400111111111111111111" }), // not an envelope
      o("d", { buyer: "old_one", shippedAt: ago(5) }), // too long ago
      o("e", { buyer: "wrote", buyerWrote: true }),
      o("f", { buyer: "had_one" }),
      o("g", { buyer: null }),
      o("h", { buyer: "no_item", itemId: null }),
      o("i", { buyer: "cancelled", status: "cancelled" }),
      o("j", { buyer: "multi", lines: 3 }),
      o("k", { buyer: "not_shipped", shippedAt: null }),
    ],
    S,
    new Set(["had_one"]),
    NOW
  );
  const send = plan.filter((p): p is Extract<typeof p, { buyer: string }> => "buyer" in p);
  assert.deepEqual(send.map((p) => [p.orderId, p.buyer, p.itemId, p.more]), [["a", "pat_ex", "111111111111", 2], ["j", "multi", "111111111111", 2]]);
  const skip = Object.fromEntries(plan.filter((p): p is Extract<typeof p, { skip: string }> => "skip" in p).map((p) => [p.orderId, p.skip]));
  assert.deepEqual(Object.keys(skip).sort(), ["b", "e", "f", "g", "h"]);
  assert.match(skip.b, /other envelope/);
  assert.match(skip.e, /already written/);
  assert.match(skip.f, /another envelope/);
});

test("nothing shipped before it was switched on gets a note", () => {
  const justOn: NoteSettings = { ...S, since: ago(0.5).toISOString() };
  assert.equal(planNotes([o("a", { shippedAt: ago(1) })], justOn, new Set(), NOW).length, 0);
  assert.equal(planNotes([o("a", { shippedAt: ago(0.2) })], justOn, new Set(), NOW).length, 1);
  assert.equal(planNotes([o("a")], { ...S, since: null }, new Set(), NOW).length, 0);
});
