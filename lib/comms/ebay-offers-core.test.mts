// Run: npx tsx --test lib/comms/ebay-offers-core.test.mts
// Shapes as fast-xml-parser hands them over; all ids and names invented.
import test from "node:test";
import assert from "node:assert/strict";
import { awaitingSeller, checkCounter, ebayOffersUrl, parseBestOffers, parseItemPrices, respondSucceeded } from "./ebay-offers-core";

const NOW = new Date("2026-11-30T18:00:00Z");
const offer = (id: string, price: number, extra: Record<string, unknown> = {}) => ({
  BestOfferID: id, ExpirationTime: "2026-12-02T18:00:00.000Z", Buyer: { UserID: "buyer_" + id }, Price: { "#text": String(price), "@_currencyID": "USD" }, Status: "Pending", Quantity: 1, BestOfferCodeType: "BuyerBestOffer", ...extra,
});

test("all active offers (no ItemID): one or many listings, one or many offers each", () => {
  const many = parseBestOffers({
    ItemBestOffersArray: {
      ItemBestOffers: [
        { Role: "Seller", Item: { ItemID: 111111111111, Title: "Old map" }, BestOfferArray: { BestOffer: [offer("1", 40), offer("2", 45, { BuyerMessage: "Would you take this?" })] } },
        { Role: "Seller", Item: { ItemID: "222222222222", Title: "Postcard lot" }, BestOfferArray: { BestOffer: offer("3", 8.5, { Quantity: "2" }) } },
      ],
    },
  });
  assert.deepEqual(many.map((o) => [o.offerId, o.itemId, o.price, o.quantity]), [["1", "111111111111", 40, 1], ["2", "111111111111", 45, 1], ["3", "222222222222", 8.5, 2]]);
  assert.equal(many[1].message, "Would you take this?");
  assert.equal(many[0].buyer, "buyer_1");
  assert.equal(many[0].currency, "USD");
  const one = parseBestOffers({ ItemBestOffersArray: { ItemBestOffers: { Item: { ItemID: "333" }, BestOfferArray: { BestOffer: offer("9", 12) } } } });
  assert.equal(one.length, 1);
  assert.deepEqual(parseBestOffers({ Ack: "Success" }), []);
  assert.deepEqual(parseBestOffers(null), []);
});

test("one listing's offers (ItemID given), and unreadable rows are dropped", () => {
  const r = parseBestOffers({ Item: { ItemID: "444" }, BestOfferArray: { BestOffer: [offer("5", 20), { BestOfferID: "6" }, { Price: "10" }, offer("7", 0)] } });
  assert.deepEqual(r.map((o) => o.offerId), ["5"]);
});

test("which offers are waiting on the seller", () => {
  const [a] = parseBestOffers({ Item: { ItemID: "1" }, BestOfferArray: { BestOffer: offer("1", 20) } });
  assert.equal(awaitingSeller(a, NOW), true);
  assert.equal(awaitingSeller({ ...a, type: "BuyerCounterOffer" }, NOW), true);
  assert.equal(awaitingSeller({ ...a, type: "SellerCounterOffer" }, NOW), false);
  assert.equal(awaitingSeller({ ...a, status: "Accepted" }, NOW), false);
  assert.equal(awaitingSeller({ ...a, status: "Declined" }, NOW), false);
  assert.equal(awaitingSeller({ ...a, expiresAt: new Date("2026-11-30T17:00:00Z") }, NOW), false);
});

test("item prices: plain listing, and a markdown sale", () => {
  const plain = parseItemPrices({ Item: { ItemID: "1", StartPrice: { "#text": "50.0", "@_currencyID": "USD" }, Quantity: 1, SellingStatus: { CurrentPrice: { "#text": "50.0", "@_currencyID": "USD" }, QuantitySold: 0, ListingStatus: "Active" }, ListingDetails: { StartTime: "2026-08-01T12:00:00.000Z" }, Storefront: { StoreCategoryID: 12345, StoreCategory2ID: 0 } } })!;
  assert.deepEqual([plain.asking, plain.original, plain.status, plain.quantityLeft, plain.currency], [50, null, "Active", 1, "USD"]);
  assert.equal(plain.listedAt!.toISOString(), "2026-08-01T12:00:00.000Z");
  assert.deepEqual(plain.storeCategoryIds, ["12345"]);
  const sale = parseItemPrices({ Item: { StartPrice: "70.0", SellingStatus: { CurrentPrice: "70.0", PromotionalSaleDetails: { OriginalPrice: { "#text": "100.0" } }, ListingStatus: "Active" } } })!;
  assert.deepEqual([sale.asking, sale.original], [70, 100]);
  // An "original" that isn't above the current price is not a sale.
  assert.equal(parseItemPrices({ Item: { StartPrice: "70", DiscountPriceInfo: { OriginalRetailPrice: "70" } } })!.original, null);
  assert.equal(parseItemPrices({}), null);
});

test("respond result", () => {
  assert.deepEqual(respondSucceeded({ RespondToBestOffer: { BestOffer: { BestOfferID: "1", CallStatus: "Success" } } }), { ok: true, detail: null });
  assert.equal(respondSucceeded({ RespondToBestOffer: { BestOffer: { BestOfferID: "1", CallStatus: "Failure" } } }).ok, false);
  assert.equal(respondSucceeded({ Ack: "Success" }).ok, false);
});

test("counter price: above the offer, up to the asking price, one item only", () => {
  const o = { amount: 20, asking: 1500, quantity: 1 };
  assert.deepEqual(checkCounter("24.50", o), { ok: true, price: 24.5 });
  assert.deepEqual(checkCounter(" $1,200 ", o), { ok: true, price: 1200 });
  assert.deepEqual(checkCounter("1500", o), { ok: true, price: 1500 });
  for (const bad of ["", "abc", "20", "19.99", "1500.01", "24.505", "24,50", "-30", "1e3", null, undefined]) assert.equal(checkCounter(bad, o).ok, false, String(bad));
  assert.equal(checkCounter("30", { ...o, asking: null }).ok, true);
  assert.equal(checkCounter("30", { ...o, quantity: 2 }).ok, false);
});

test("the offer's page on eBay", () => {
  assert.equal(ebayOffersUrl("111111111111"), "https://www.ebay.com/bo/seller/showOffers/111111111111");
  assert.equal(ebayOffersUrl(null), null);
  assert.equal(ebayOffersUrl("x/../y"), null);
});
