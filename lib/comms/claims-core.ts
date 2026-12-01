// Shipping-protection claims (Phase COMMS-6b): which programme covers a
// package, when a claim may be filed, and what to have ready. Pure — see
// claims-core.test.mts.
//
// The portal doesn't file anything. Each programme has its own form; this
// works out the dates, gathers the facts and keeps track.
//
// Rules as published on Nov 30 2026 (recheck if a claim is refused on dates):
//   eBay Standard Envelope   lost: file no sooner than 30 days and no later
//                            than 90 days after the label was created.
//                            Covers up to $20 (one item) or $50 (combined
//                            order), never more than the sold price.
//                            https://www.ebay.com/help/selling/shipping-items/setting-shipping-options/ebay-standard-envelope?id=5308
//   USPS (insured services)  lost: no sooner than 6 days (online filing) and
//                            no later than 60 days after mailing. Damaged or
//                            missing contents: at once, within 60 days.
//                            https://faq.usps.com/articles/Knowledge/Domestic-Claims-The-Basics
//   Pirate Ship USPS labels  filed with USPS directly; the Pirate Ship
//                            shipment page is the proof of postage.
//                            https://support.pirateship.com/en/articles/4808542-how-do-i-file-a-usps-insurance-claim

export type ClaimRoute = "ese" | "usps" | "none";
export type ClaimReason = "lost" | "damaged";
export const CLAIM_STATUSES = ["waiting", "filed", "paid", "denied", "dropped"] as const;
export type ClaimStatus = (typeof CLAIM_STATUSES)[number];

export type ClaimFacts = {
  venue: string;
  shippedAt: Date | null;
  trackingNumber: string | null;
  carrier: string | null;
  /** "pirate_ship" when known. */
  labelVia: string | null;
  /** What the buyer paid for the item(s), without shipping, when known. */
  itemTotal: number | null;
  itemCount: number;
};

export type ClaimPlan = {
  route: ClaimRoute;
  /** Plain name of who the claim goes to. */
  program: string;
  /** Where to start the claim. */
  fileUrl: string | null;
  fileHow: string;
  earliest: Date | null;
  latest: Date | null;
  /** The most the programme pays, when it has a fixed cap. */
  cap: number | null;
  /** What can be asked for: the item total, limited by the cap. */
  amount: number | null;
  notes: string[];
};

const DAY = 86400_000;
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * DAY);
export const isEse = (tracking: string | null | undefined) => /^ESUS/i.test(String(tracking ?? "").trim());

export function planClaim(f: ClaimFacts, reason: ClaimReason): ClaimPlan {
  const none = (why: string): ClaimPlan => ({ route: "none", program: "No shipping protection found", fileUrl: null, fileHow: "", earliest: null, latest: null, cap: null, amount: null, notes: [why] });
  if (!f.shippedAt) return none("This order hasn't shipped.");

  if (isEse(f.trackingNumber)) {
    const cap = f.itemCount > 1 ? 50 : 20;
    const amount = f.itemTotal == null ? null : Math.min(cap, Math.round(f.itemTotal * 100) / 100);
    return {
      route: "ese",
      program: "eBay Standard Envelope shipping protection",
      fileUrl: "https://www.ebay.com/help/selling/shipping-items/setting-shipping-options/ebay-standard-envelope?id=5308",
      fileHow: "eBay's Standard Envelope help page has the File a claim button. Or: Seller Hub → Shipping labels → the label's More actions → Create claim.",
      earliest: reason === "lost" ? addDays(f.shippedAt, 30) : f.shippedAt,
      latest: addDays(f.shippedAt, 90),
      cap,
      amount,
      notes: [
        `Covers up to $${cap} (${f.itemCount > 1 ? "combined order" : "single item"}), never more than the sold price.`,
        "eBay counts from the day the label was created; the dates here count from the ship date, so file a few days inside them.",
        "eBay asks for: the buyer's first and last name, the tracking number, the eBay item number, a screenshot of the order details, and a screenshot of the buyer's message or request.",
      ],
    };
  }

  if (!f.trackingNumber) return none("There is no tracking number on file. Stamped mail carries no insurance.");
  if ((f.carrier ?? "USPS").toUpperCase() !== "USPS") return none(`This went by ${f.carrier}. Claims for that carrier aren't worked out here yet.`);

  const pirate = f.labelVia === "pirate_ship";
  return {
    route: "usps",
    program: "USPS insurance included with the service",
    fileUrl: "https://www.usps.com/help/claims.htm",
    fileHow: "File online at usps.com (needs a USPS.com account).",
    earliest: reason === "lost" ? addDays(f.shippedAt, 6) : f.shippedAt,
    latest: addDays(f.shippedAt, 60),
    cap: null,
    amount: f.itemTotal,
    notes: [
      "Only services that include insurance can be claimed (Ground Advantage, Priority Mail). Check the service on the label first: this page can't tell it from the tracking number.",
      pirate ? "Proof of postage: the shipment page on Pirate Ship (print or save it). Pirate Ship says to enter $0.00 for the insurance fee, since the cover is built in." : "Proof of postage: the label record from where it was bought (eBay: Seller Hub → Shipping labels).",
      "USPS also wants proof of value (the eBay order details showing the sold price).",
      reason === "damaged" ? "Keep the item and all the packaging until the claim is settled; USPS may ask to inspect them." : "USPS runs a Missing Mail search before it decides a lost-package claim.",
    ],
  };
}

export type Window = "too_early" | "open" | "closing" | "closed" | "unknown";

/** Where today falls in a claim's filing window. "closing" = 10 days or fewer left. */
export function windowState(earliest: Date | null, latest: Date | null, now = new Date()): Window {
  if (!latest) return "unknown";
  if (now.getTime() > latest.getTime()) return "closed";
  if (earliest && now.getTime() < earliest.getTime()) return "too_early";
  return latest.getTime() - now.getTime() <= 10 * DAY ? "closing" : "open";
}
