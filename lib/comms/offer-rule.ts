// Todd's offer rule (Phase COMMS-5). Pure — see offer-rule.test.mts.
//
// The lowest offer accepted AUTOMATICALLY (he will often take less by hand):
//   * any item, any age: an offer within 10% of the asking price;
//   * listed more than 30 days: the lower of 20% off the original price and
//     5% below the sale price ($100 on sale at $90 → $80; at $70 → $66.50).
// All four numbers are settings.
//
// "Asking" in the first rule is the listing's own price, before any sale.
// (Measured from the sale price it would always undercut the 5%-below-sale
// rule and Todd's $66.50 example could never apply.) So a new item that is
// already on sale for more than 10% off is only auto-accepted at its sale
// price; the deeper floor waits for the 30 days.

export type OfferMode = "live" | "watch" | "off";

export type OfferSettings = {
  /** live = accept qualifying offers; watch = only say what it would do; off = don't look. */
  mode: OfferMode;
  /** Accept within this % of asking, at any age. */
  nearAskingPct: number;
  /** Listings older than this many days get the deeper floor. */
  agedDays: number;
  /** Aged floor: this % off the original price… */
  agedOffOriginalPct: number;
  /** …or this % below the sale price, whichever is lower. */
  agedBelowSalePct: number;
};

export const DEFAULT_OFFER_SETTINGS: OfferSettings = { mode: "live", nearAskingPct: 10, agedDays: 30, agedOffOriginalPct: 20, agedBelowSalePct: 5 };

/** However the settings are written, the rule never accepts under this share of asking. */
export const HARD_FLOOR_SHARE = 0.5;

const pct = (v: unknown, fallback: number, max: number) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 && n <= max ? Math.round(n * 100) / 100 : fallback;
};

export function cleanOfferSettings(raw: unknown): OfferSettings {
  const r = (raw ?? {}) as Record<string, unknown>;
  const d = DEFAULT_OFFER_SETTINGS;
  const days = Number(r.agedDays);
  return {
    mode: r.mode === "watch" || r.mode === "off" || r.mode === "live" ? r.mode : d.mode,
    nearAskingPct: pct(r.nearAskingPct, d.nearAskingPct, 50),
    agedDays: Number.isFinite(days) && days >= 0 && days <= 3650 ? Math.round(days) : d.agedDays,
    agedOffOriginalPct: pct(r.agedOffOriginalPct, d.agedOffOriginalPct, 50),
    agedBelowSalePct: pct(r.agedBelowSalePct, d.agedBelowSalePct, 50),
  };
}

export type OfferFacts = {
  /** The offer, per item. */
  amount: number;
  /** What the listing asks right now (the sale price during a sale). */
  asking: number | null;
  /** The price before any sale; same as asking when there is none. */
  original: number | null;
  /** When the listing went up; null = unknown (treated as new). */
  listedAt: Date | null;
};

export type OfferDecision = {
  verdict: "accept" | "leave";
  /** The lowest amount the rule would take for this item today. */
  floor: number | null;
  aged: boolean;
  onSale: boolean;
  /** One plain sentence for the inbox. */
  reason: string;
};

// The floor is cut to the cent, not rounded up: a marketplace's own "20% off"
// button offers $30.29 on a $37.87 listing (20% off is $30.296), and that
// offer is what a 20% rule means to accept.
const cents = (n: number) => Math.floor(n * 100 + 1e-6) / 100;
export const usd = (n: number) => `$${n.toFixed(2)}`;

export function decideOffer(f: OfferFacts, s: OfferSettings, now = new Date()): OfferDecision {
  const none = (reason: string): OfferDecision => ({ verdict: "leave", floor: null, aged: false, onSale: false, reason });
  if (!Number.isFinite(f.amount) || f.amount <= 0) return none("The offer amount couldn't be read.");
  if (f.asking == null || !Number.isFinite(f.asking) || f.asking <= 0) return none("The listing's asking price isn't known, so the rule didn't decide.");
  const asking = f.asking;
  const original = f.original != null && Number.isFinite(f.original) && f.original >= asking ? f.original : asking;
  const onSale = original > asking + 0.005;
  const days = f.listedAt ? (now.getTime() - f.listedAt.getTime()) / 86400_000 : null;
  const aged = days != null && days > s.agedDays;

  // Never above what the listing asks today.
  const near = Math.min(asking, original * (1 - s.nearAskingPct / 100));
  let floor = near;
  let why = near >= asking - 0.005 ? `the ${usd(asking)} sale price; it is already more than ${s.nearAskingPct}% off ${usd(original)}` : `within ${s.nearAskingPct}% of the ${usd(original)} ${onSale ? "original " : "asking "}price`;
  if (aged) {
    const offOriginal = original * (1 - s.agedOffOriginalPct / 100);
    const belowSale = asking * (1 - s.agedBelowSalePct / 100);
    const agedFloor = onSale ? Math.min(offOriginal, belowSale) : offOriginal;
    if (agedFloor < floor) {
      floor = agedFloor;
      why = onSale && belowSale < offOriginal
        ? `listed over ${s.agedDays} days and on sale: ${s.agedBelowSalePct}% below the ${usd(asking)} sale price`
        : `listed over ${s.agedDays} days: ${s.agedOffOriginalPct}% off the ${usd(original)} ${onSale ? "original " : ""}price`;
    }
  }
  floor = cents(floor);
  if (floor < asking * HARD_FLOOR_SHARE) return { verdict: "leave", floor, aged, onSale, reason: `The settings put the floor at ${usd(floor)}, under half the asking price. Left for you.` };
  if (f.amount + 0.004 >= floor) return { verdict: "accept", floor, aged, onSale, reason: `${usd(f.amount)} is at or above your floor of ${usd(floor)} (${why}).` };
  return { verdict: "leave", floor, aged, onSale, reason: `${usd(f.amount)} is below your automatic floor of ${usd(floor)} (${why}).` };
}
