// Run: npx tsx --test lib/sites.test.mts
import test from "node:test";
import assert from "node:assert/strict";
import { SITES, SITE_KEYS, placeItem, qualifyingSet, siteForCoupon, siteForHost, siteSets, type SiteCategory } from "./sites";

// A small store: paper under TES, records under R&R, sheet music and church
// ephemera under both, housewares under neither.
const cat = (
  categoryId: string,
  parentCategoryId: string | null,
  tes = false,
  rnr = false,
  extra: Partial<SiteCategory> = {}
): SiteCategory => ({
  categoryId,
  parentCategoryId,
  isEphemeralState: tes,
  isRevelryReverence: rnr,
  ...extra,
});
const CATS: SiteCategory[] = [
  cat("paper", null, true),
  cat("postcards", "paper"),
  cat("sheet-music", "paper", false, true),
  cat("church-paper", "paper", false, true),
  cat("records", null, false, true),
  cat("gospel-lps", "records"),
  cat("alabama-lps", "records"),
  cat("religion-books", null, false, true),
  cat("housewares", null),
  cat("cookie-jars", "housewares"),
];
const SETS = siteSets(CATS);

test("site registry: keys, hosts and coupon prefixes are distinct", () => {
  assert.deepEqual([...SITE_KEYS], ["fia", "tes", "rnr"]);
  const hosts = SITE_KEYS.flatMap((k) => [...SITES[k].hosts]);
  assert.equal(new Set(hosts).size, hosts.length);
  const prefixes = SITE_KEYS.map((k) => SITES[k].couponPrefix);
  assert.equal(new Set(prefixes).size, prefixes.length);
  for (const k of SITE_KEYS) assert.equal(SITES[k].key, k);
  assert.equal(SITES.rnr.live, false);
});

test("siteForHost", () => {
  assert.equal(siteForHost("revelryandreverence.com").key, "rnr");
  assert.equal(siteForHost("WWW.RevelryAndReverence.com:443").key, "rnr");
  assert.equal(siteForHost("revelryreverence.com").key, "rnr");
  assert.equal(siteForHost("rnr.localhost:3000").key, "rnr");
  assert.equal(siteForHost("theephemeralstate.com").key, "tes");
  assert.equal(siteForHost("tes.localhost:3000").key, "tes");
  assert.equal(siteForHost("www.foundinalabama.com").key, "fia");
  assert.equal(siteForHost("something-else.vercel.app").key, "fia");
  assert.equal(siteForHost(null).key, "fia");
});

test("siteForCoupon", () => {
  assert.equal(siteForCoupon("REVAB12CD")?.key, "rnr");
  assert.equal(siteForCoupon("tesab12cd")?.key, "tes");
  assert.equal(siteForCoupon("FIAAB12CD")?.key, "fia");
  assert.equal(siteForCoupon("XYZ123"), null);
  assert.equal(siteForCoupon(""), null);
});

test("qualifyingSet: a flagged parent covers its children", () => {
  assert.deepEqual([...SETS.tes].sort(), ["church-paper", "paper", "postcards", "sheet-music"]);
  assert.deepEqual(
    [...SETS.rnr].sort(),
    ["alabama-lps", "church-paper", "gospel-lps", "records", "religion-books", "sheet-music"]
  );
  // A parent loop in the data must not hang the walk.
  const loop = [cat("a", "b"), cat("b", "a")];
  assert.equal(qualifyingSet(loop, (c) => c.isEphemeralState).size, 0);
});

test("placeItem: records and religion books live at R&R", () => {
  assert.deepEqual(placeItem({ cats: ["gospel-lps"] }, SETS), { shownOn: ["fia", "rnr"], home: "rnr", rnrByFlagOnly: false });
  assert.deepEqual(placeItem({ cats: ["religion-books", null] }, SETS), { shownOn: ["fia", "rnr"], home: "rnr", rnrByFlagOnly: false });
  // An Alabama gospel LP: home R&R, still shown on FIA.
  assert.deepEqual(placeItem({ cats: ["gospel-lps", "alabama-lps"] }, SETS).home, "rnr");
});

test("placeItem: paper stays with TES even when R&R shows it", () => {
  assert.deepEqual(placeItem({ cats: ["sheet-music"] }, SETS), { shownOn: ["fia", "tes", "rnr"], home: "tes", rnrByFlagOnly: false });
  assert.deepEqual(placeItem({ cats: ["church-paper"] }, SETS).home, "tes");
  assert.deepEqual(placeItem({ cats: ["postcards"] }, SETS), { shownOn: ["fia", "tes"], home: "tes", rnrByFlagOnly: false });
  // Second category in R&R, first in TES: still TES.
  assert.equal(placeItem({ cats: ["postcards", "gospel-lps"] }, SETS).home, "tes");
});

test("placeItem: the religious flag adds R&R without moving the home", () => {
  assert.deepEqual(placeItem({ cats: ["cookie-jars"], religious: true }, SETS), { shownOn: ["fia", "rnr"], home: "fia", rnrByFlagOnly: true });
  assert.deepEqual(placeItem({ cats: ["cookie-jars"], religious: false }, SETS), { shownOn: ["fia"], home: "fia", rnrByFlagOnly: false });
  assert.deepEqual(placeItem({ cats: ["cookie-jars"], religious: null }, SETS), { shownOn: ["fia"], home: "fia", rnrByFlagOnly: false });
  // A flagged postcard is paper: shown on all three, home TES.
  assert.deepEqual(placeItem({ cats: ["postcards"], religious: true }, SETS), { shownOn: ["fia", "tes", "rnr"], home: "tes", rnrByFlagOnly: true });
  // A "no" on an item whose category is already R&R does not remove it.
  assert.deepEqual(placeItem({ cats: ["gospel-lps"], religious: false }, SETS).shownOn, ["fia", "rnr"]);
});

test("placeItem: no categories at all is a plain FIA item", () => {
  assert.deepEqual(placeItem({ cats: [null, undefined] }, SETS), { shownOn: ["fia"], home: "fia", rnrByFlagOnly: false });
});

// The real shape of the store: Books & Magazines is a TES category, religion
// books sit under it but live at R&R; religious postcards are a TES shelf
// that R&R only links to.
const REAL: SiteCategory[] = [
  cat("books", null, true),
  cat("religion", "books", false, true, { homeSite: "rnr" }),
  cat("hymnals", "books", false, true, { homeSite: "rnr" }),
  cat("fiction", "books"),
  cat("postcards", null, true),
  cat("religious-postcards", "postcards", false, true, { rnrLinkOut: true }),
  cat("city-postcards", "postcards"),
  cat("records", null, false, true),
  cat("lps", "records"),
  cat("gospel-lps", "lps"),
  cat("housewares", null, false, false, { homeSite: "tes" }),
  cat("vault", null, false, true, { rnrLinkOut: true }),
  cat("vault-open", "vault", false, true),
  cat("junk", null, false, false, { homeSite: "nonsense" }),
];
const REAL_SETS = siteSets(REAL);

test("siteSets: link-only categories are listed, not stocked", () => {
  assert.deepEqual([...REAL_SETS.rnr].sort(), ["gospel-lps", "hymnals", "lps", "records", "religion", "vault-open"]);
  assert.deepEqual([...REAL_SETS.rnrLinks].sort(), ["religious-postcards", "vault"]);
  assert.equal(REAL_SETS.home.get("religion"), "rnr");
  assert.equal(REAL_SETS.home.get("fiction"), undefined);
  assert.equal(REAL_SETS.home.has("junk"), false);
});

test("placeItem: a home override moves religion books to R&R", () => {
  assert.deepEqual(placeItem({ cats: ["religion"] }, REAL_SETS), { shownOn: ["fia", "tes", "rnr"], home: "rnr", rnrByFlagOnly: false });
  assert.equal(placeItem({ cats: ["hymnals", "religion"] }, REAL_SETS).home, "rnr");
  // No override: an ordinary book stays a TES item.
  assert.deepEqual(placeItem({ cats: ["fiction"] }, REAL_SETS), { shownOn: ["fia", "tes"], home: "tes", rnrByFlagOnly: false });
  // The flag inherits three levels down.
  assert.equal(placeItem({ cats: ["gospel-lps"] }, REAL_SETS).home, "rnr");
});

test("placeItem: an override is ignored when that site does not show the item", () => {
  assert.equal(placeItem({ cats: ["housewares"] }, REAL_SETS).home, "fia");
});

test("placeItem: link-only keeps the items out of R&R", () => {
  assert.deepEqual(placeItem({ cats: ["religious-postcards"] }, REAL_SETS), { shownOn: ["fia", "tes"], home: "tes", rnrByFlagOnly: false });
  // The per-item flag still works on one of them.
  assert.deepEqual(placeItem({ cats: ["religious-postcards"], religious: true }, REAL_SETS).shownOn, ["fia", "tes", "rnr"]);
  // A second category that IS stocked on R&R brings the item in.
  assert.deepEqual(placeItem({ cats: ["religious-postcards", "religion"] }, REAL_SETS).shownOn, ["fia", "tes", "rnr"]);
  assert.deepEqual(placeItem({ cats: ["city-postcards"] }, REAL_SETS).shownOn, ["fia", "tes"]);
});
