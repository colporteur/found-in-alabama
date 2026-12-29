// eBay Best Offers as the Trading API returns them → plain rows. Pure — see
// ebay-offers-core.test.mts. Written from eBay's GetBestOffers / GetItem
// reference; anything that doesn't read cleanly is dropped (and so left for
// Todd), never guessed.

type Row = Record<string, unknown>;

const arr = (v: unknown): Row[] => (v == null ? [] : Array.isArray(v) ? (v as Row[]) : [v as Row]);
const str = (v: unknown): string | null => {
  if (v == null) return null;
  const s = typeof v === "object" ? (v as Row)["#text"] : v;
  return s == null || String(s) === "" ? null : String(s);
};
const num = (v: unknown): number | null => {
  const s = str(v);
  const n = s == null ? NaN : Number(s);
  return Number.isFinite(n) ? n : null;
};
const date = (v: unknown): Date | null => {
  const s = str(v);
  const d = s ? new Date(s) : null;
  return d && !Number.isNaN(d.getTime()) ? d : null;
};
const currencyOf = (v: unknown): string | null => (v && typeof v === "object" ? str((v as Row)["@_currencyID"]) : null);

export type EbayOffer = {
  offerId: string;
  itemId: string;
  title: string | null;
  buyer: string | null;
  /** As eBay gives it. */
  price: number;
  quantity: number;
  currency: string | null;
  expiresAt: Date | null;
  /** BuyerBestOffer | BuyerCounterOffer | SellerCounterOffer */
  type: string | null;
  status: string | null;
  message: string | null;
};

/** Every offer in a GetBestOffers response, whichever of its two shapes came back. */
export function parseBestOffers(res: unknown): EbayOffer[] {
  const r = (res ?? {}) as Row;
  const groups: { item: Row; offers: Row[] }[] = [];
  // No ItemID in the request: one group per listing.
  for (const g of arr((r.ItemBestOffersArray as Row | undefined)?.ItemBestOffers)) {
    groups.push({ item: (g.Item as Row) ?? {}, offers: arr((g.BestOfferArray as Row | undefined)?.BestOffer) });
  }
  // ItemID given: one listing at the top level.
  if (r.BestOfferArray) groups.push({ item: (r.Item as Row) ?? {}, offers: arr((r.BestOfferArray as Row).BestOffer) });

  const out: EbayOffer[] = [];
  for (const g of groups) {
    const itemId = str(g.item.ItemID);
    for (const o of g.offers) {
      const offerId = str(o.BestOfferID);
      const price = num(o.Price);
      if (!itemId || !offerId || price == null || price <= 0) continue;
      out.push({
        offerId,
        itemId,
        title: str(g.item.Title),
        buyer: str((o.Buyer as Row | undefined)?.UserID),
        price,
        quantity: Math.max(1, Math.round(num(o.Quantity) ?? 1)),
        currency: currencyOf(o.Price),
        expiresAt: date(o.ExpirationTime),
        type: str(o.BestOfferCodeType),
        status: str(o.Status),
        message: str(o.BuyerMessage),
      });
    }
  }
  return out;
}

/** Is this an offer from a buyer that is still waiting on the seller? */
export function awaitingSeller(o: EbayOffer, now = new Date()): boolean {
  if (o.type === "SellerCounterOffer") return false; // ours, waiting on them
  if (o.status && !/^(Pending|Active)$/i.test(o.status)) return false;
  if (o.expiresAt && o.expiresAt.getTime() <= now.getTime()) return false;
  return true;
}

export type EbayItemPrices = {
  /** What the listing asks now. */
  asking: number | null;
  /** Its price before a markdown sale, when eBay says there is one. */
  original: number | null;
  listedAt: Date | null;
  status: string | null;
  quantityLeft: number | null;
  currency: string | null;
  storeCategoryIds: string[];
};

/** The prices the rule needs, from a GetItem response. */
export function parseItemPrices(res: unknown): EbayItemPrices | null {
  const item = ((res ?? {}) as Row).Item as Row | undefined;
  if (!item) return null;
  const selling = (item.SellingStatus as Row | undefined) ?? {};
  const promo = (selling.PromotionalSaleDetails as Row | undefined) ?? {};
  const discount = (item.DiscountPriceInfo as Row | undefined) ?? {};
  const listing = (item.ListingDetails as Row | undefined) ?? {};
  const store = (item.Storefront as Row | undefined) ?? {};
  const asking = num(selling.CurrentPrice) ?? num(item.StartPrice) ?? num(item.BuyItNowPrice);
  // A markdown sale: eBay keeps the pre-sale price beside the current one.
  const originals = [num(promo.OriginalPrice), num(discount.OriginalRetailPrice)].filter((n): n is number => n != null && asking != null && n > asking);
  const qty = num(item.Quantity);
  const sold = num(selling.QuantitySold) ?? 0;
  return {
    asking,
    original: originals.length ? Math.max(...originals) : null,
    listedAt: date(listing.StartTime),
    status: str(selling.ListingStatus),
    quantityLeft: qty == null ? null : qty - sold,
    currency: currencyOf(selling.CurrentPrice) ?? currencyOf(item.StartPrice),
    storeCategoryIds: [str(store.StoreCategoryID), str(store.StoreCategory2ID)].filter((s): s is string => !!s && s !== "0"),
  };
}

/** eBay's limit on the note that goes with a counter. */
export const COUNTER_NOTE_MAX = 250;

/** eBay's own page for the offers on one listing. */
export const ebayOffersUrl = (itemId: string | null): string | null => (itemId && /^\d{6,20}$/.test(itemId) ? `https://www.ebay.com/bo/seller/showOffers/${itemId}` : null);

/**
 * May Todd counter this offer at this price? eBay wants the counter's total
 * for the quantity, and whether it reports a multi-item offer per item or in
 * total isn't known, so those are answered on eBay.
 */
export function checkCounter(price: unknown, offer: { amount: number; asking: number | null; quantity: number }): { ok: true; price: number } | { ok: false; error: string } {
  const raw = String(price ?? "").trim().replace(/^\$/, "").replace(/,(?=\d{3}(\D|$))/g, "");
  if (!/^(\d+(\.\d{1,2})?|\.\d{1,2})$/.test(raw)) return { ok: false, error: "Enter the counter as a dollar amount, like 24.50." };
  const n = Number(raw);
  if (offer.quantity > 1) return { ok: false, error: `This offer is for ${offer.quantity} items. Counter it on eBay.` };
  if (n <= offer.amount) return { ok: false, error: `A counter has to be more than the buyer's $${offer.amount.toFixed(2)}.` };
  if (offer.asking != null && n > offer.asking) return { ok: false, error: `A counter can't be more than your $${offer.asking.toFixed(2)} asking price.` };
  return { ok: true, price: n };
}

/** Did RespondToBestOffer say the action took? */
export function respondSucceeded(res: unknown): { ok: boolean; detail: string | null } {
  const offers = arr((((res ?? {}) as Row).RespondToBestOffer as Row | undefined)?.BestOffer);
  if (!offers.length) return { ok: false, detail: "eBay returned no result for the offer" };
  const bad = offers.find((o) => !/^Success$/i.test(str(o.CallStatus) ?? ""));
  return bad ? { ok: false, detail: `eBay said ${str(bad.CallStatus) ?? "nothing"} for offer ${str(bad.BestOfferID) ?? ""}`.trim() } : { ok: true, detail: null };
}
