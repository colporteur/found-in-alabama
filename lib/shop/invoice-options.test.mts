import test from "node:test";
import assert from "node:assert/strict";
import { chosenWeBuy, cleanOptions, mergePicks, packageHaul, storyLine, withOption } from "./invoice-options.ts";

const it = (id: string) => ({ id, title: `Item ${id}`, price: "5.00", img: null });

test("picks come first, automatic items fill in, sold ones are replaced", () => {
  const auto = ["a", "b", "c", "d", "e"].map(it);
  assert.deepEqual(mergePicks([it("z"), it("b")], auto, new Set()).map((x) => x.id), ["z", "b", "a", "c"]);
  assert.deepEqual(mergePicks([it("z"), it("b")], auto, new Set(["z", "a"])).map((x) => x.id), ["b", "c", "d", "e"]);
  assert.deepEqual(mergePicks([], auto, new Set()).map((x) => x.id), ["a", "b", "c", "d"]);
});

test("a package has a haul only when every item came from the same published one", () => {
  const pub = new Set(["x", "y"]);
  assert.equal(packageHaul(["x", "x"], pub), "x");
  assert.equal(packageHaul(["x", "y"], pub), null);
  assert.equal(packageHaul(["x", null], pub), null);
  assert.equal(packageHaul(["gone"], pub), null);
  assert.equal(packageHaul([], pub), null);
});

test("story line: the haul, the general page, or nothing", () => {
  assert.equal(storyLine("haul", "x", 1)!.slug, "x");
  assert.match(storyLine("haul", "x", 2)!.head, /items were/);
  assert.equal(storyLine("haul", null, 1)!.slug, null);
  assert.equal(storyLine("general", "x", 1)!.slug, null);
  assert.equal(storyLine("off", "x", 1), null);
});

test("options: clearing the last choice forgets the package; junk is dropped", () => {
  let o = withOption({}, "p", { note: "Hi", page2: false });
  assert.deepEqual(o, { p: { note: "Hi", page2: false } });
  o = withOption(withOption(o, "p", { note: "" }), "p", { page2: undefined });
  assert.deepEqual(o, {});
  assert.deepEqual(cleanOptions({ p: { story: "nope", picks: [{ title: 3 }] }, q: 4 }), {});
  assert.deepEqual(cleanOptions([1]), {});
});

test("We buy line: automatic, another store's, none, or a store that stopped buying", () => {
  const fia = { site: "fia" }, tes = { site: "tes" };
  assert.equal(chosenWeBuy(undefined, fia, [fia, tes]), fia);
  assert.equal(chosenWeBuy(undefined, null, [fia, tes]), null);
  assert.equal(chosenWeBuy("tes", fia, [fia, tes]), tes);
  assert.equal(chosenWeBuy("tes", null, [fia, tes]), tes);
  assert.equal(chosenWeBuy("off", fia, [fia, tes]), null);
  assert.equal(chosenWeBuy("rnr", fia, [fia, tes]), null);
  assert.deepEqual(cleanOptions({ p: { weBuy: "tes" }, q: { weBuy: "x" } }), { p: { weBuy: "tes" } });
});
