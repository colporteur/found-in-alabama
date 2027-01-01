// Run: npx tsx --test lib/listings/search-terms.test.mts
import test from "node:test";
import assert from "node:assert/strict";
import { cleanTerms, ebaySoldUrl, makeTerms, nextTerms, parseTerms, termsOutdated, worthPointUrl } from "./search-terms";
import { parseWriteOutput } from "./rules";

test("the WorthPoint address matches the one its own search box makes", () => {
  assert.equal(
    worthPointUrl("vintage Lima scrapbook"),
    "https://www.worthpoint.com/inventory/search?query=vintage+Lima+scrapbook&categories="
  );
});

test("special characters can't break out of the query", () => {
  const u = new URL(worthPointUrl("A&P tea #5 50% café"));
  assert.equal(u.searchParams.get("query"), "A&P tea #5 50% café");
  assert.equal(u.searchParams.get("categories"), "");
  const e = new URL(ebaySoldUrl("A&P tea"));
  assert.equal(e.searchParams.get("_nkw"), "A&P tea");
  assert.equal(e.searchParams.get("LH_Sold"), "1");
  assert.equal(e.searchParams.get("LH_Complete"), "1");
});

test("terms are plain words: no quotes, exclusions or doubles, and a word limit", () => {
  assert.equal(cleanTerms('"Lima" -Ohio, (scrapbook) lima', 8), "Lima Ohio scrapbook");
  assert.equal(cleanTerms("one two three four five", 4), "one two three four");
  assert.equal(cleanTerms("Coca-Cola O’Brien 1/2 A&P St. Louis", 8), "Coca-Cola O'Brien 1/2 A&P St Louis");
  assert.equal(cleanTerms(null, 4), "");
});

test("a save without terms keeps the old ones, a save with terms replaces them", () => {
  const old = makeTerms({ broad: "Lima scrapbook", tight: "Lima Ohio scrapbook 1920s album school band trip" }, "Old", "hand")!;
  assert.deepEqual(parseTerms(JSON.parse(JSON.stringify(old))), old);
  assert.deepEqual(nextTerms(old, { broad: "", tight: "" }, "New", "claude"), old);
  const next = nextTerms(old, { broad: "Lima yearbook", tight: "" }, "New", "claude")!;
  assert.equal(next.broad, "Lima yearbook");
  assert.equal(next.tight, "");
  assert.equal(next.by, "claude");
  assert.equal(nextTerms(undefined, { broad: "", tight: "" }, "New", "ai"), null);
});

test("outdated only when the title really changed", () => {
  const t = makeTerms({ broad: "Lima scrapbook" }, "Lima  Scrapbook", "ai")!;
  assert.equal(termsOutdated(t, "lima scrapbook "), false);
  assert.equal(termsOutdated(t, "Lima Yearbook"), true);
  assert.equal(termsOutdated(t, ""), false);
});

test("the writer's reply carries the terms, and may leave them out", () => {
  const base = { title: "Lima Ohio High School Scrapbook 1920s Photos Programs Band Trip", description: "d".repeat(60) };
  const a = parseWriteOutput(JSON.stringify({ ...base, search_broad: "Lima scrapbook", search_tight: "Lima Ohio school scrapbook 1920s" }));
  assert.ok(a.ok && a.value.searchBroad === "Lima scrapbook" && a.value.searchTight === "Lima Ohio school scrapbook 1920s");
  const b = parseWriteOutput(JSON.stringify(base));
  assert.ok(b.ok && b.value.searchBroad === "");
});
