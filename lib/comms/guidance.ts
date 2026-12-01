// How Todd answers the common questions (Phase COMMS-3). Kept in one place
// so the connector, the Quick draft button and any other assistant all work
// from the same wording. Pure text and small rules — no I/O.

import { feedbackWindow, isStandardEnvelope } from "./ebay-core";

export const VOICE = `Write as Todd, the seller: warm, plain and brief (two to five sentences). Thank the buyer where it fits. Sign off "Todd". Never include a phone number, email address, web link other than a tracking link, or any suggestion to deal outside the marketplace. State only what the facts given support; if something isn't known, say you'll check rather than guess. Never promise a refund, return, cancellation or discount — Todd decides those himself.`;

export const WHERE_IS_IT = `"When will it arrive / it hasn't come" replies:
- Thank them for checking in and say you're sorry it hasn't arrived yet.
- Give the date it shipped and how it was sent.
- If it went by eBay Standard Envelope: explain that this is letter mail with limited tracking — it is scanned only at sorting centers, so the tracking often shows little or nothing until it is delivered, unfortunately. A "delivered" scan can also appear a day or two before the envelope reaches the mailbox.
- If it has ordinary tracking: give the tracking number and say what the last scan shows only if you actually know it.
- If it went by stamped mail with no tracking: say so plainly.
- Offer to make it right if it hasn't turned up in a few more days.
- If the order hasn't shipped yet, say when it will go out; don't apologize for a delay that hasn't happened.`;

export const SIZE_ESTIMATE = `"What size is this / will it fit" replies:
- Look at the listing photos (tag, label, the garment laid flat) and the title and description.
- Lead with what is known for certain: the tag size, brand, and any measurements already in the listing.
- Then give a careful estimate of fit ("this looks like it would fit a modern women's medium") based on the tag, the brand's usual sizing and the proportions in the photos. Vintage sizes usually run smaller than modern ones — say so when the piece is vintage.
- Call it an estimate in plain words. Don't give measurements in inches unless they are in the listing or clearly readable in a photo.
- Todd accepts that estimates are sometimes off; don't offer to measure the item unless he asks.`;

export type ShipFacts = {
  shippedAt: string | null;
  trackingNumber: string | null;
  carrier: string | null;
  status: string;
  /** "pirate_ship" when the label is known to have been bought there. */
  labelVia?: string | null;
};

/** How the package went, in words a reply can use. */
export function labelType(o: ShipFacts): string {
  if (o.status === "cancelled") return "cancelled order";
  if (!o.shippedAt) return "not shipped yet";
  if (isStandardEnvelope(o.trackingNumber)) return "eBay Standard Envelope (letter mail, limited tracking)";
  if (o.labelVia === "pirate_ship") return `${o.carrier ?? "USPS"} with tracking (Pirate Ship label${o.trackingNumber ? "" : "; tracking not on file yet"})`;
  if (!o.trackingNumber) return "mail without tracking (likely stamped)";
  return `${o.carrier ?? "USPS"} with tracking`;
}

export function shipSummary(o: ShipFacts, now = new Date()): string {
  const how = labelType(o);
  if (!o.shippedAt) return `This order has ${how === "cancelled order" ? "been cancelled" : "not shipped yet"}.`;
  const shipped = new Date(o.shippedAt);
  const days = Math.max(0, Math.floor((now.getTime() - shipped.getTime()) / 86400_000));
  const fb = feedbackWindow(shipped, now);
  return [
    `Shipped ${shipped.toLocaleDateString("en-US", { timeZone: "America/Chicago", month: "long", day: "numeric" })} (${days} day${days === 1 ? "" : "s"} ago) by ${how}.`,
    o.trackingNumber ? `Tracking number ${o.trackingNumber}.` : "",
    fb ? `Feedback can still be left for at least ${Math.max(0, fb.daysLeftAtLeast)} more days.` : "",
  ].filter(Boolean).join(" ");
}
