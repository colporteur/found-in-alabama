// Run: npx tsx --test lib/ebay/orders.test.mts
// Made-up order in the Fulfillment API's shape (public repo: no real buyers).
import test from "node:test";
import assert from "node:assert/strict";
import { parseEbayOrders } from "./orders";

const SAMPLE = {
  total: 1,
  orders: [
    {
      orderId: "01-23456-78901",
      creationDate: "2026-10-09T14:03:11.000Z",
      orderFulfillmentStatus: "NOT_STARTED",
      buyer: { username: "sample_buyer", buyerRegistrationAddress: { fullName: "Pat Example" } },
      pricingSummary: { total: { value: "24.74", currency: "USD" }, deliveryCost: { value: "5.00", currency: "USD" } },
      cancelStatus: { cancelState: "NONE_REQUESTED" },
      totalMarketplaceFee: { value: "3.41", currency: "USD" },
      fulfillmentStartInstructions: [
        {
          shippingStep: {
            shipTo: {
              fullName: "Pat Example",
              contactAddress: { addressLine1: "123 Main St", city: "Springfield", stateOrProvince: "IL", postalCode: "62701", countryCode: "US" },
            },
          },
        },
      ],
      lineItems: [
        { lineItemId: "10001", legacyItemId: "117400000001", title: "Postcard A", sku: "NA12", quantity: 1, lineItemCost: { value: "9.87" },
          ebayCollectAndRemitTaxes: [{ taxType: "STATE_SALES_TAX", amount: { value: "1.08", currency: "USD" }, collectionMethod: "NET" }] },
        { lineItemId: "10002", legacyItemId: "117400000002", title: "Postcard B", quantity: 1, lineItemCost: { value: "9.87" },
          ebayCollectAndRemitTaxes: [{ taxType: "STATE_SALES_TAX", amount: { value: "1.07", currency: "USD" } }] },
      ],
    },
    { orderId: "", lineItems: [] },
  ],
};

test("parseEbayOrders reads buyer, ship-to, totals and combined lines", () => {
  const [o, ...rest] = parseEbayOrders(SAMPLE);
  assert.equal(rest.length, 0);
  assert.equal(o.orderId, "01-23456-78901");
  assert.equal(o.buyerUsername, "sample_buyer");
  assert.equal(o.buyerName, "Pat Example");
  assert.equal(o.shipTo?.city, "Springfield");
  assert.equal(o.total, 24.74);
  assert.equal(o.shipping, 5);
  assert.equal(o.fees, 3.41);
  assert.equal(o.tax, 2.15);
  assert.equal(o.cancelled, false);
  assert.deepEqual(o.lines.map((l) => [l.legacyItemId, l.lineCost]), [["117400000001", 9.87], ["117400000002", 9.87]]);
});

test("cancelled orders are flagged", () => {
  const [o] = parseEbayOrders({ orders: [{ ...SAMPLE.orders[0], cancelStatus: { cancelState: "CANCELED" } }] });
  assert.equal(o.cancelled, true);
});

test("no tax arrays → tax unknown (null)", () => {
  const lines = SAMPLE.orders[0].lineItems.map(({ ebayCollectAndRemitTaxes: _t, ...l }) => l);
  const [o] = parseEbayOrders({ orders: [{ ...SAMPLE.orders[0], lineItems: lines }] });
  assert.equal(o.tax, null);
});

import { parseEbayShipments, pickShipment } from "./orders";

test("shipments: tracking, carrier and ship date; the one with tracking wins", () => {
  const list = parseEbayShipments({
    fulfillments: [
      { fulfillmentId: "a", shippedDate: "2026-11-20T15:00:00.000Z", shippingCarrierCode: "USPS", lineItems: [] },
      { fulfillmentId: "b", shipmentTrackingNumber: "9400 1000 0000 0000 0000 00", shippedDate: "2026-11-19T15:00:00.000Z", shippingCarrierCode: "USPS" },
    ],
    total: 2,
  });
  assert.equal(list.length, 2);
  assert.deepEqual(pickShipment(list), { trackingNumber: "9400100000000000000000", carrier: "USPS", shippedAt: "2026-11-19T15:00:00.000Z" });
  assert.equal(pickShipment(parseEbayShipments({ fulfillments: [{ shippedDate: "2026-11-20T15:00:00.000Z" }] }))!.trackingNumber, null);
  assert.equal(pickShipment(parseEbayShipments({})), null);
  assert.equal(pickShipment(parseEbayShipments(null)), null);
});
