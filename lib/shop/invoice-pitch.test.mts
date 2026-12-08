// Run: npx tsx --test lib/shop/invoice-pitch.test.mts
import test from "node:test";
import assert from "node:assert/strict";
import { choosePitch, makeCounter, pickSite, planPitch, shelfOptions, stockNumber, type PitchCat, type RnrPitch } from "./invoice-pitch";
import { cleanCode, newCode } from "./coupons";
import { couponFits } from "./coupon-fit";

const cat = (id: string, parent: string | null, name: string, tes = false, extra: Partial<PitchCat> = {}): PitchCat => ({
  categoryId: id, parentCategoryId: parent, name, isEphemeralState: tes, invoiceLabel: null, invoiceCountLevel: "self", ...extra,
});
// Postcards (TES) > Alabama postcards ; Books (FIA) > UA books
const cats = [
  cat("pc", null, "Postcards", true, { invoiceLabel: "postcards" }),
  cat("pcal", "pc", "Alabama"),
  cat("bk", null, "Books"),
  cat("ua", "bk", "University of Alabama", false, { invoiceLabel: "University of Alabama items" }),
  cat("rare", "bk", "Rare &amp; Odd"),
];
const tesSet = new Set(["pc", "pcal"]);
const items = [
  ...Array.from({ length: 4329 }, () => ({ cats: ["pc"] })),
  ...Array.from({ length: 10 }, () => ({ cats: ["pcal", "ua"] })),
  ...Array.from({ length: 63 }, () => ({ cats: ["ua"] })),
  ...Array.from({ length: 3 }, () => ({ cats: ["rare"] })),
];

test("stockNumber rounds down and says 'over'", () => {
  assert.equal(stockNumber(73), "73");
  assert.equal(stockNumber(140), "140");
  assert.equal(stockNumber(147), "over 140");
  assert.equal(stockNumber(4329), "over 4,300");
  assert.equal(stockNumber(12500), "over 12,000");
});

test("pickSite: website orders keep their site; marketplace goes by the priciest item's categories", () => {
  assert.equal(pickSite("tes", [{ price: 5, cats: ["ua"] }], tesSet).site, "tes");
  assert.deepEqual(pickSite("ebay", [{ price: 5, cats: ["ua"] }, { price: 9, cats: ["pcal"] }], tesSet), { site: "tes", cat: "pcal" });
  assert.deepEqual(pickSite("mercari", [{ price: 20, cats: ["ua"] }, { price: 9, cats: ["pcal"] }], tesSet), { site: "fia", cat: "ua" });
  assert.deepEqual(pickSite("ebay", [{ price: 5, cats: [] }], tesSet), { site: "fia", cat: null });
});

test("counter: subtree counts, items once, TES only counts TES items", () => {
  const fia = makeCounter(cats, items, "fia", tesSet);
  assert.equal(fia.total, 4405);
  assert.equal(fia.of("pc"), 4339);
  assert.equal(fia.of("ua"), 73);
  assert.equal(fia.of("bk"), 76);
  const tes = makeCounter(cats, items, "tes", tesSet);
  assert.equal(tes.total, 4339);
  assert.equal(tes.of("ua"), 10);
});

test("choosePitch: label, climb to parent under the minimum, then the store", () => {
  const base = { cats, tesSet, slugOf: (_s: "fia" | "tes", id: string) => (id === "pc" ? "postcards" : null), code: "TES7K3QX9" };
  const t = choosePitch({ ...base, site: "tes", startCat: "pcal", counter: makeCounter(cats, items, "tes", tesSet), min: 25 });
  assert.equal(t.categoryId, "pc");
  assert.equal(t.text, "theephemeralstate.com has over 4,300 postcards in stock today");
  assert.equal(t.url, "https://theephemeralstate.com/shop/postcards?code=TES7K3QX9");
  const fia = makeCounter(cats, items, "fia", tesSet);
  const u = choosePitch({ ...base, site: "fia", startCat: "ua", counter: fia, min: 25, code: null });
  assert.equal(u.text, "foundinalabama.com has 73 University of Alabama items in stock today");
  const r = choosePitch({ ...base, site: "fia", startCat: "rare", counter: fia, min: 25, code: null });
  assert.equal(r.text, "foundinalabama.com has 76 items in Books in stock today");
  const s = choosePitch({ ...base, site: "fia", startCat: "rare", counter: fia, min: 1000, code: null });
  assert.equal(s.categoryId, null);
  assert.equal(s.text, "foundinalabama.com has over 4,400 items in stock today");
  assert.equal(s.url, "https://foundinalabama.com/");
  // "parent" starts one level up
  const cats2 = cats.map((c) => (c.categoryId === "ua" ? { ...c, invoiceCountLevel: "parent" as const } : c));
  const p = choosePitch({ ...base, cats: cats2, site: "fia", startCat: "ua", counter: fia, min: 25, code: null });
  assert.equal(p.categoryId, "bk");
  // TES never climbs out of TES categories
  const tesNo = choosePitch({ ...base, site: "tes", startCat: "pcal", counter: makeCounter(cats, items, "tes", tesSet), min: 100000 });
  assert.equal(tesNo.categoryId, null);
});

test("codes: TES prefix, clean scanned codes", () => {
  assert.match(newCode(6, "TES"), /^TES[A-Z0-9]{6}$/);
  assert.equal(cleanCode(" tes7k3qx9 "), "TES7K3QX9");
  assert.equal(cleanCode("HELLO123"), null);
  assert.equal(cleanCode(null), null);
});

test("fit still works with a taller coupon", () => {
  assert.equal(couponFits(300, 150, 547), true);
  assert.equal(couponFits(420, 150, 547), false);
});

test("catch-all categories are never named", () => {
  const c2 = [...cats, cat("oth", null, "Other", false, { catchAll: true })];
  const its = [...items, ...Array.from({ length: 50 }, () => ({ cats: ["oth"] }))];
  const p = choosePitch({ site: "fia", startCat: "oth", cats: c2, counter: makeCounter(c2, its, "fia", tesSet), tesSet, min: 25, slugOf: () => null });
  assert.equal(p.categoryId, null);
});

test("Todd's pick: planPitch and exact shelves", async () => {
  const { planPitch, shelfLabel } = await import("./invoice-pitch");
  const lines = [{ price: 20, cats: ["ua"] }, { price: 9, cats: ["pcal"] }];
  assert.deepEqual(planPitch("ebay", lines, null, tesSet), { site: "fia", cat: "ua", exact: false });
  assert.deepEqual(planPitch("ebay", lines, "pcal", tesSet), { site: "tes", cat: "pcal", exact: true });
  assert.deepEqual(planPitch("ebay", lines, "store", tesSet), { site: "fia", cat: null, exact: true });
  // a TES shelf pitched for foundinalabama.com
  assert.deepEqual(planPitch("ebay", lines, "fia:pcal", tesSet), { site: "fia", cat: "pcal", exact: true });
  const tes = makeCounter(cats, items, "tes", tesSet);
  // exact: Alabama postcards (10) even though it's under the minimum
  const p = choosePitch({ site: "tes", startCat: "pcal", cats, counter: tes, tesSet, min: 25, slugOf: () => null, exact: true });
  assert.equal(p.categoryId, "pcal");
  assert.equal(p.text, "theephemeralstate.com has 10 items in Alabama in stock today");
  const s = choosePitch({ site: "fia", startCat: null, cats, counter: makeCounter(cats, items, "fia", tesSet), tesSet, min: 25, slugOf: () => null, exact: true });
  assert.equal(s.categoryId, null);
  assert.equal(shelfLabel({ cats }, "pcal", 10), "Postcards › Alabama (10)");
});

// ─── Revelry & Reverence (pitched only once that store is live) ─────────────
// Records are an R&R shelf. Sheet music is paper: a TES shelf that R&R also
// shows, so its home stays TES. Religion books sit under TES Books here but
// live at R&R (a home override).
const rCats = [
  cat("pc", null, "Postcards", true, { invoiceLabel: "postcards" }),
  cat("rec", null, "Vinyl / Records", false, { invoiceLabel: "records" }),
  cat("gos", "rec", "Southern Gospel LPs"),
  cat("sm", null, "Sheet Music", true),
  cat("rel", null, "Religion", true, { invoiceLabel: "religion books" }),
  cat("hw", null, "Housewares"),
];
const rTes = new Set(["pc", "sm", "rel"]);
const rnr: RnrPitch = {
  set: new Set(["rec", "gos", "sm", "rel"]),
  isHome: (cs) => cs.some((c) => c === "rec" || c === "gos" || c === "rel"),
};
const rItems = [
  ...Array.from({ length: 300 }, () => ({ cats: ["gos"] })),
  ...Array.from({ length: 195 }, () => ({ cats: ["rec"] })),
  ...Array.from({ length: 148 }, () => ({ cats: ["sm"] })),
  ...Array.from({ length: 280 }, () => ({ cats: ["rel"] })),
  ...Array.from({ length: 900 }, () => ({ cats: ["pc"] })),
  ...Array.from({ length: 50 }, () => ({ cats: ["hw"] })),
];

test("pickSite: without R&R nothing changes", () => {
  const lines = [{ price: 20, cats: ["gos"] }];
  assert.deepEqual(pickSite("ebay", lines, rTes), { site: "fia", cat: "gos" });
  assert.deepEqual(pickSite("ebay", lines, rTes, null), { site: "fia", cat: "gos" });
  // An R&R website order before launch falls back to the old rule.
  assert.deepEqual(pickSite("rnr", lines, rTes, null), { site: "fia", cat: "gos" });
});

test("pickSite: with R&R, a package pitches the store its priciest item lives in", () => {
  assert.deepEqual(pickSite("ebay", [{ price: 20, cats: ["gos"] }, { price: 5, cats: ["pc"] }], rTes, rnr), { site: "rnr", cat: "gos" });
  // Religion books: a TES category, but home R&R.
  assert.deepEqual(pickSite("mercari", [{ price: 12, cats: ["rel"] }], rTes, rnr), { site: "rnr", cat: "rel" });
  // Sheet music is shown on R&R but lives at TES.
  assert.deepEqual(pickSite("ebay", [{ price: 9, cats: ["sm"] }], rTes, rnr), { site: "tes", cat: "sm" });
  // The priciest item decides.
  assert.deepEqual(pickSite("ebay", [{ price: 30, cats: ["pc"] }, { price: 5, cats: ["gos"] }], rTes, rnr), { site: "tes", cat: "pc" });
  assert.deepEqual(pickSite("ebay", [{ price: 30, cats: ["hw"] }], rTes, rnr), { site: "fia", cat: "hw" });
  // Website orders pitch their own store.
  assert.deepEqual(pickSite("rnr", [{ price: 30, cats: ["hw"] }], rTes, rnr), { site: "rnr", cat: null });
  assert.deepEqual(pickSite("rnr", [{ price: 30, cats: ["gos"] }], rTes, rnr), { site: "rnr", cat: "gos" });
  assert.deepEqual(pickSite("tes", [{ price: 30, cats: ["gos"] }], rTes, rnr), { site: "tes", cat: null });
  assert.deepEqual(pickSite("fia", [{ price: 30, cats: ["gos"] }], rTes, rnr), { site: "fia", cat: "gos" });
});

test("planPitch: Alabama buyers and picks, with R&R", () => {
  const lines = [{ price: 20, cats: ["gos"] }];
  assert.deepEqual(planPitch("ebay", lines, null, rTes, false, rnr), { site: "rnr", cat: "gos", exact: false });
  // An Alabama address still pitches Found in Alabama.
  assert.deepEqual(planPitch("ebay", lines, null, rTes, true, rnr), { site: "fia", cat: "gos", exact: false });
  assert.deepEqual(planPitch("ebay", lines, "rnr:rec", rTes, true, rnr), { site: "rnr", cat: "rec", exact: true });
  // "rnr:" on a shelf that is not in the store, or before launch, is FIA.
  assert.deepEqual(planPitch("ebay", lines, "rnr:hw", rTes, false, rnr), { site: "fia", cat: "hw", exact: true });
  assert.deepEqual(planPitch("ebay", lines, "rnr:rec", rTes, false, null), { site: "fia", cat: "rec", exact: true });
  assert.deepEqual(planPitch("ebay", lines, "store", rTes, false, rnr), { site: "rnr", cat: null, exact: true });
});

test("choosePitch + makeCounter: an R&R shelf, its link and its REV code", () => {
  const counter = makeCounter(rCats, rItems, "rnr", rTes, rnr.set);
  assert.equal(counter.total, 923);
  assert.equal(counter.of("rec"), 495);
  assert.equal(counter.of("pc"), 0);
  const slugOf = (_s: string, id: string) => (id === "rec" ? "records" : id === "gos" ? "southern-gospel-lps" : null);
  const p = choosePitch({ site: "rnr", startCat: "gos", cats: rCats, counter, tesSet: rTes, rnrSet: rnr.set, min: 400, slugOf, code: "REVAB12CD" });
  assert.equal(p.site, "rnr");
  assert.equal(p.categoryId, "rec");
  assert.equal(p.text, "revelryandreverence.com has over 490 records in stock today");
  assert.equal(p.url, "https://revelryandreverence.com/shop/records?code=REVAB12CD");
  // A shelf outside the store falls back to the whole store.
  const whole = choosePitch({ site: "rnr", startCat: "hw", cats: rCats, counter, tesSet: rTes, rnrSet: rnr.set, min: 25, slugOf });
  assert.equal(whole.categoryId, null);
  assert.equal(whole.text, "revelryandreverence.com has over 920 items in stock today");
});

test("shelfOptions: R&R is offered only when the store is live and stocks the shelf", () => {
  const counters = {
    fia: makeCounter(rCats, rItems, "fia", rTes),
    tes: makeCounter(rCats, rItems, "tes", rTes),
    rnr: makeCounter(rCats, rItems, "rnr", rTes, rnr.set),
  };
  const before = shelfOptions({ cats: rCats, tesSet: rTes, counters }, "rec", true);
  assert.deepEqual(before.map((o) => o.value), ["rec"]);
  assert.equal(before[0].label, "Vinyl / Records (495) — all subshelves");
  const after = shelfOptions({ cats: rCats, tesSet: rTes, counters, rnr }, "rec", true);
  assert.deepEqual(after.map((o) => o.value), ["rec", "rnr:rec"]);
  assert.match(after[1].label, /· R&R$/);
  assert.deepEqual(shelfOptions({ cats: rCats, tesSet: rTes, counters, rnr }, "sm", false).map((o) => o.value), ["sm", "fia:sm", "rnr:sm"]);
  assert.deepEqual(shelfOptions({ cats: rCats, tesSet: rTes, counters, rnr }, "hw", false).map((o) => o.value), ["hw"]);
});

test("coupon codes: REV is one of ours", () => {
  assert.equal(cleanCode(" revab12cd "), "REVAB12CD");
  assert.match(newCode(6, "REV"), /^REV[A-Z0-9]{6}$/);
});
