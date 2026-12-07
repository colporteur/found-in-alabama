// Where Todd leaves feedback for a buyer, per marketplace (pure). See
// feedback-link-core.test.mts. Pages checked live on Dec 7 2026:
//
//   eBay      no address opens one transaction's feedback form (the
//             /fdbk/leave_feedback page ignores item and transaction
//             numbers and shows eight at a time). The order's own page has
//             a "Leave feedback" button, so the link goes there.
//   Mercari   the order status page; its "Rating" step is where a seller
//             rates the buyer, once the buyer has rated.
//   Depop     "Leave Feedback" is on a sale's receipt, which is reached from
//             the Sold list. The receipt's number isn't in Depop's emails
//             and the list's search box isn't part of the address, so the
//             link opens the list and the buyer's name is searched there.
//   Poshmark, Whatnot, Etsy: a seller can't leave feedback for a buyer.

export type FeedbackLink = {
  url: string;
  /** e.g. "Leave feedback on eBay" */
  label: string;
  /** What to press once there. */
  hint: string;
  /** Text worth a copy button beside the link (Depop: the buyer's name to search). */
  copy: string | null;
};

export function feedbackLink(venue: string, f: { ebayOrderId?: string | null; mercariItemId?: string | null; buyer?: string | null }): FeedbackLink | null {
  if (venue === "ebay") {
    const id = String(f.ebayOrderId ?? "").trim();
    if (!/^\d{2}-\d{5}-\d{5}$/.test(id)) return null;
    return { url: `https://www.ebay.com/mesh/ord/details?orderid=${id}`, label: "Leave feedback on eBay", hint: "Press “Leave feedback” on the order’s page.", copy: null };
  }
  if (venue === "mercari") {
    const id = String(f.mercariItemId ?? "").trim();
    if (!/^m\d{6,16}$/.test(id)) return null;
    return { url: `https://www.mercari.com/transaction/order_status/${id}/`, label: "Rate the buyer on Mercari", hint: "The Rating step opens once the buyer has rated you.", copy: null };
  }
  if (venue === "depop") {
    const buyer = String(f.buyer ?? "").trim().replace(/^@/, "");
    if (!/^[\w.-]{2,40}$/.test(buyer)) return null;
    return { url: "https://www.depop.com/sellinghub/sold-items/", label: "Leave feedback on Depop", hint: `Search ${buyer} in the Sold list, open the sale, then “Leave Feedback”.`, copy: buyer };
  }
  return null;
}
