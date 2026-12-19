// Run: npx tsx --test lib/listings/nifty.test.mts
import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_TEMPLATES, niftyIdFrom, parseTemplates, pickTemplateKey } from "./nifty";

test("template ids come from ids or Nifty edit links", () => {
  const id = "16ac8099-ee60-460d-9f15-db1495288754";
  assert.equal(niftyIdFrom(`https://app.nifty.ai/inventory/edit/${id}`), id);
  assert.equal(niftyIdFrom("nope"), null);
  const t = parseTemplates({ book: `https://app.nifty.ai/inventory/edit/${id}`, media: "junk" });
  assert.equal(t.book, id);
  assert.equal(t.media, DEFAULT_TEMPLATES.media);
});

test("which template a draft uses", () => {
  const pc = "Collectibles > Postcards & Supplies > Postcards > Topographical Postcards";
  assert.equal(pickTemplateKey({ kind: "postcard", categoryPath: pc, shippingProfile: "envelope", title: "Linen Postcard Selma" }), "postcard");
  assert.equal(pickTemplateKey({ kind: "postcard", categoryPath: pc, title: "RPPC Depot Real Photo" }), "photo");
  assert.equal(pickTemplateKey({ kind: "book", categoryPath: "Books & Magazines > Books" }), "book");
  assert.equal(pickTemplateKey({ kind: "record", categoryPath: "Music > Vinyl Records" }), "media");
  // Media Mail records/CDs/DVDs stay on the media template (Dec 19 2026)
  assert.equal(pickTemplateKey({ kind: "record", categoryPath: "Music > Vinyl Records", shippingProfile: "media" }), "media");
  assert.equal(pickTemplateKey({ kind: "other", categoryPath: "Movies & TV > DVDs & Blu-ray Discs", shippingProfile: "media" }), "media");
  assert.equal(pickTemplateKey({ kind: "other", categoryPath: "Collectibles > Paper", shippingProfile: "media" }), "book");
  assert.equal(pickTemplateKey({ kind: "ephemera", shippingProfile: "calculated" }), "paper_calculated");
  assert.equal(pickTemplateKey({ kind: "ephemera", shippingProfile: "envelope" }), "paper_envelope");
  assert.equal(pickTemplateKey({ kind: "other", categoryPath: "Collectibles > Advertising", shippingProfile: "calculated" }), "general");
});

test("private notes: haul slug first, then FIA id and bin", async () => {
  const { niftyPrivateNotes } = await import("./nifty.ts");
  const id = "16ac8099-ee60-460d-9f15-db1495288754";
  const notes = niftyPrivateNotes(id, "C-12", "paper-patches-talladega-sale");
  assert.equal(notes, "paper-patches-talladega-sale | FIA 16ac8099 | SKU: C-12");
  // The Nifty capture takes the first word as the haul slug.
  assert.equal(notes.trim().toLowerCase().split(/[\s,]+/)[0], "paper-patches-talladega-sale");
  assert.equal(niftyPrivateNotes(id, "C-12", null), "FIA 16ac8099 | SKU: C-12");
  assert.equal(niftyPrivateNotes(id, null, "Bad Slug!"), "FIA 16ac8099");
});

test("hashtagFreeDescription: Depop-safe card numbers", async () => {
  const { hashtagFreeDescription } = await import("./nifty.ts");
  assert.equal(
    hashtagFreeDescription("Includes Canseco #389, Ryan #13, Bagwell # 755 and #RC-12. #vintage #1 seed."),
    "Includes Canseco No. 389, Ryan No. 13, Bagwell No. 755 and RC-12. vintage No. 1 seed."
  );
});

test("back to approved: only in-Nifty drafts Nifty never showed FIA", async () => {
  const { backToApprovedBlock } = await import("./nifty.ts");
  assert.equal(backToApprovedBlock({ status: "in_nifty", captured: false }), null);
  assert.match(String(backToApprovedBlock({ status: "in_nifty", captured: true })), /in Nifty/);
  assert.match(String(backToApprovedBlock({ status: "published", captured: false })), /published/);
  assert.match(String(backToApprovedBlock({ status: "approved", captured: false })), /approved/);
});
