// The buying board (WE-BUY-2): the stages a We buy submission moves through
// once Todd answers it, and the arithmetic of his payment terms — one third
// when a shipment is moving, the rest within two business days of delivery.
// Pure, and safe to import in the browser — see deal-core.test.mts.
//
// Recording a stage or a payment here is bookkeeping. Nothing in this file
// (or anything that uses it) sends money, an offer or a message.

export const STAGES = ["new", "offer_sent", "agreed", "arranged", "in_transit", "received", "paid", "declined", "withdrawn"] as const;
export type Stage = (typeof STAGES)[number];
export const isStage = (v: unknown): v is Stage => (STAGES as readonly string[]).includes(String(v));

export const STAGE_LABEL: Record<Stage, string> = {
  new: "New",
  offer_sent: "Offer sent",
  agreed: "Agreed",
  arranged: "Label sent / pickup set",
  in_transit: "On its way",
  received: "Received",
  paid: "Paid in full",
  declined: "Declined",
  withdrawn: "Withdrawn",
};

/** Stages still in play, in the order the board shows them. */
export const OPEN_STAGES: readonly Stage[] = ["new", "offer_sent", "agreed", "arranged", "in_transit", "received"];
export const CLOSED_STAGES: readonly Stage[] = ["paid", "declined", "withdrawn"];
export const isClosed = (s: Stage) => CLOSED_STAGES.includes(s);
const ORDER: Record<Stage, number> = { new: 0, offer_sent: 1, agreed: 2, arranged: 3, in_transit: 4, received: 5, paid: 6, declined: 9, withdrawn: 9 };

/**
 * Where a deal lands when Todd records a fact that implies a stage. It only
 * ever moves forward, and never out of a closed stage: recording a tracking
 * number on a paid deal leaves it paid.
 */
export function advance(current: Stage, to: Stage): Stage {
  if (isClosed(current)) return current;
  return ORDER[to] > ORDER[current] ? to : current;
}

export const SHIP_PAYERS = ["todd", "seller", "none"] as const;
export type ShipPayer = (typeof SHIP_PAYERS)[number];
export const SHIP_PAYER_LABEL: Record<ShipPayer, string> = { todd: "I pay (I send a label)", seller: "Seller pays", none: "No shipping (pickup or meet-up)" };

const cents = (v: string | number | null | undefined): number => {
  const n = Math.round(Number(v ?? 0) * 100);
  return Number.isFinite(n) ? n : 0;
};
export const dollars = (c: number): string => (c / 100).toFixed(2);

export type PaymentPlan = {
  /** One third, due once tracking shows the package moving. Rounded down to the cent. */
  first: string;
  /** Everything else, due after delivery and inspection. */
  balance: string;
};

/** Split an agreed price by Todd's terms: a third up front, the rest on inspection. */
export function paymentPlan(agreed: string | number | null | undefined): PaymentPlan | null {
  const total = cents(agreed);
  if (total <= 0) return null;
  const first = Math.floor(total / 3);
  return { first: dollars(first), balance: dollars(total - first) };
}

export type Owed = { paid: string; remaining: string; overpaid: string | null; settled: boolean };

export function owed(agreed: string | number | null | undefined, payments: (string | number)[]): Owed | null {
  const total = cents(agreed);
  if (total <= 0) return null;
  const paid = payments.reduce((sum: number, p) => sum + cents(p), 0);
  return { paid: dollars(paid), remaining: dollars(Math.max(0, total - paid)), overpaid: paid > total ? dollars(paid - total) : null, settled: paid >= total };
}

/**
 * The date the balance is due: two business days after delivery. Dates are
 * plain calendar days (YYYY-MM-DD), so there is no time zone to get wrong.
 * Saturdays and Sundays don't count; holidays are not known here.
 */
export function addBusinessDays(day: string, n: number): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  if (Number.isNaN(d.getTime())) return null;
  let left = n;
  while (left > 0) {
    d.setUTCDate(d.getUTCDate() + 1);
    const w = d.getUTCDay();
    if (w !== 0 && w !== 6) left--;
  }
  return d.toISOString().slice(0, 10);
}
export const balanceDueBy = (receivedDay: string | null | undefined): string | null => (receivedDay ? addBusinessDays(receivedDay, 2) : null);

/** Today as a calendar day in US Central, where Todd keeps his dates. */
export function centralDay(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export type DealFacts = {
  stage: Stage;
  agreedAmount: string | null;
  shippingPayer: ShipPayer | null;
  trackingNumber: string | null;
  /** Calendar days, YYYY-MM-DD. */
  movingDay: string | null;
  receivedDay: string | null;
  payments: string[];
};

export type NextStep = { text: string; /** YYYY-MM-DD when there is a date to keep */ due: string | null; /** Todd owes something now */ urgent: boolean };

/** What Todd should do next on a deal, in his own terms. */
export function nextStep(d: DealFacts): NextStep {
  const plan = paymentPlan(d.agreedAmount);
  const o = owed(d.agreedAmount, d.payments);
  const paidCents = cents(o?.paid);
  switch (d.stage) {
    case "new":
      return { text: "Look it over and reply: an offer, a question, or a pass.", due: null, urgent: false };
    case "offer_sent":
      return { text: "Waiting on the seller's answer.", due: null, urgent: false };
    case "agreed":
      if (d.shippingPayer === "todd") return { text: "Send the prepaid label.", due: null, urgent: true };
      if (d.shippingPayer === "none") return { text: "Set a time and place.", due: null, urgent: true };
      return { text: "Waiting for the seller to ship and send tracking.", due: null, urgent: false };
    case "arranged":
      return { text: d.shippingPayer === "none" ? "Pickup or meet-up is set. Pay when you collect it." : "Waiting for tracking to show the package moving.", due: null, urgent: false };
    case "in_transit":
      if (plan && paidCents < cents(plan.first)) return { text: `Pay the first third: $${dollars(cents(plan.first) - paidCents)}.`, due: d.movingDay, urgent: true };
      return { text: "First third is paid. Waiting for delivery.", due: null, urgent: false };
    case "received": {
      const due = balanceDueBy(d.receivedDay);
      if (o && !o.settled) return { text: `Inspect it and pay the balance: $${o.remaining}.`, due, urgent: true };
      return { text: "Inspect it. Nothing is owed.", due, urgent: false };
    }
    case "paid":
      return { text: "Done.", due: null, urgent: false };
    case "declined":
      return { text: "You passed on this one.", due: null, urgent: false };
    case "withdrawn":
      return { text: "The seller withdrew.", due: null, urgent: false };
  }
}

/** Is a dated step late? */
export const overdue = (due: string | null, today: string = centralDay()): boolean => !!due && due < today;

/** "$1,250", "1250.5" → "1250.00"; empty → null; anything else → undefined (a mistake). */
export function moneyField(v: unknown): string | null | undefined {
  const s = String(v ?? "").replace(/[$,\s]/g, "");
  if (!s) return null;
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(s)) return undefined;
  return Number(s).toFixed(2);
}

export const dayField = (v: unknown): string | null | undefined => {
  const s = String(v ?? "").trim();
  if (!s) return null;
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && addBusinessDays(s, 0) === s ? s : undefined;
};
