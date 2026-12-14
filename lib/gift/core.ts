// Gift certificates (GIFT-1): the rules, with no database and no network,
// so they can be tested on their own. All money here is whole cents.
//
// A certificate is stored money. It pays for items and shipping, keeps
// whatever is left, and can be used alongside an invoice coupon code (the
// code lowers the price of the items; the certificate pays).

export type GiftSite = "fia" | "tes" | "rnr";
export const GIFT_SITES: readonly GiftSite[] = ["fia", "tes", "rnr"];

/** Todd's limits (Dec 14 2026): $15 minimum; the $250 cap is a fraud guard. */
export const GIFT_MIN_CENTS = 1500;
export const GIFT_MAX_CENTS = 25000;
export const GIFT_PRESET_CENTS = [1500, 2500, 5000, 10000] as const;
/** Federal law: no expiry sooner than five years from issue. */
export const GIFT_VALID_YEARS = 5;
/** Stripe will not take a card payment smaller than this. */
export const STRIPE_MIN_CHARGE_CENTS = 50;
export const GIFT_MESSAGE_MAX = 500;

// ─── codes ──────────────────────────────────────────────────────────────────

// No look-alikes (0/O, 1/I/L), same alphabet as the invoice coupon codes.
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const CODE_BODY = 12;
const CODE_RE = new RegExp(`^GIFT[${ALPHABET}]{${CODE_BODY}}$`);

/** A new code as stored: GIFT + 12 characters, no dashes. An invoice coupon
 *  code is FIA/TES/REV + 4 to 12, so the two can never be mistaken. */
export function newGiftCode(): string {
  // Web Crypto, so this file also loads in the browser (the purchase form
  // uses cleanGiftPurchase). Bytes at or above the largest multiple of the
  // alphabet's length are thrown away, so every character is equally likely.
  const limit = 256 - (256 % ALPHABET.length);
  let s = "GIFT";
  while (s.length < 4 + CODE_BODY) {
    const bytes = new Uint8Array(32);
    globalThis.crypto.getRandomValues(bytes);
    for (const b of bytes) {
      if (b < limit && s.length < 4 + CODE_BODY) s += ALPHABET[b % ALPHABET.length];
    }
  }
  return s;
}

/** A code as typed, pasted or read off a label, in its stored form; null
 *  when it cannot be one of ours. Spaces, dashes and case do not matter. */
export function cleanGiftCode(raw: string | null | undefined): string | null {
  const c = String(raw ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  return CODE_RE.test(c) ? c : null;
}

/** GIFT-7K3Q-X9BM-2TRW, as printed and emailed. */
export function showGiftCode(code: string): string {
  const body = code.slice(4);
  return `GIFT-${body.slice(0, 4)}-${body.slice(4, 8)}-${body.slice(8, 12)}`;
}

/** For the buyer's confirmation: only the last four characters show. */
export function maskGiftCode(code: string): string {
  return `GIFT-••••-••••-${code.slice(-4)}`;
}

// ─── money ──────────────────────────────────────────────────────────────────

export function dollars(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  const c = Math.abs(Math.round(cents));
  return `${sign}$${Math.floor(c / 100)}.${String(c % 100).padStart(2, "0")}`;
}

/** "25", "$25.00", 25 → 2500. Null for anything that is not plain money. */
export function parseCents(raw: unknown): number | null {
  const s = String(raw ?? "").trim().replace(/^\$/, "").replace(/,/g, "");
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(s)) return null;
  return Math.round(parseFloat(s) * 100);
}

/** The amount of a certificate someone wants to buy, or why not. */
export function giftAmount(raw: unknown): { ok: true; cents: number } | { ok: false; error: string } {
  const cents = parseCents(raw);
  if (cents == null) return { ok: false, error: "Enter an amount in dollars." };
  if (cents < GIFT_MIN_CENTS) return { ok: false, error: `Gift certificates start at ${dollars(GIFT_MIN_CENTS)}.` };
  if (cents > GIFT_MAX_CENTS) return { ok: false, error: `Gift certificates go up to ${dollars(GIFT_MAX_CENTS)}. For more, buy two.` };
  return { ok: true, cents };
}

// ─── dates ──────────────────────────────────────────────────────────────────

/** Five years from the day it is issued (or, for a dated send, the day it
 *  is sent, so the recipient gets the whole term). */
export function giftExpiry(from: Date): Date {
  const d = new Date(from.getTime());
  d.setUTCFullYear(d.getUTCFullYear() + GIFT_VALID_YEARS);
  return d;
}

/** Today's date in US Central as YYYY-MM-DD. */
export function centralDay(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** "December 14, 2031" from a Date or a YYYY-MM-DD day. */
export function longDate(d: Date | string): string {
  const date = typeof d === "string" ? new Date(`${d}T12:00:00Z`) : d;
  return new Intl.DateTimeFormat("en-US", { timeZone: typeof d === "string" ? "UTC" : "America/Chicago", year: "numeric", month: "long", day: "numeric" }).format(date);
}

// ─── a purchase, as the form sends it ───────────────────────────────────────

export type GiftMailTo = { name: string; line1: string; line2: string | null; city: string; state: string; zip: string };

export type GiftPurchase = {
  site: GiftSite;
  amountCents: number;
  delivery: "email" | "mail";
  recipientName: string;
  /** Null for a mailed certificate. */
  recipientEmail: string | null;
  fromName: string;
  message: string | null;
  /** YYYY-MM-DD (US Central) to email it on; null = as soon as it is paid. */
  sendOn: string | null;
  mailTo: GiftMailTo | null;
};

const EMAIL_RE = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[a-z]{2,}$/i;
export function cleanEmail(raw: unknown): string | null {
  const e = String(raw ?? "").trim().toLowerCase();
  return e.length <= 254 && EMAIL_RE.test(e) ? e : null;
}

const text = (v: unknown, max: number): string =>
  String(v ?? "").replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "").replace(/[ \t]+/g, " ").trim().slice(0, max);

/** Checks the gift certificate form. Everything is rebuilt from the raw
 *  input here; the browser is not trusted for the amount or anything else. */
export function cleanGiftPurchase(raw: unknown, today: string = centralDay()): { ok: true; purchase: GiftPurchase } | { ok: false; error: string } {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const site = GIFT_SITES.find((s) => s === r.site);
  if (!site) return { ok: false, error: "Unknown store." };
  const amt = giftAmount(r.amount);
  if (!amt.ok) return amt;
  const delivery = r.delivery === "mail" ? "mail" : "email";
  const recipientName = text(r.recipientName, 80);
  if (!recipientName) return { ok: false, error: "Who is it for? Add the recipient's name." };
  const fromName = text(r.fromName, 80);
  if (!fromName) return { ok: false, error: "Add your name, so they know who it is from." };
  const message = text(r.message, GIFT_MESSAGE_MAX) || null;

  let recipientEmail: string | null = null;
  let sendOn: string | null = null;
  let mailTo: GiftMailTo | null = null;
  if (delivery === "email") {
    recipientEmail = cleanEmail(r.recipientEmail);
    if (!recipientEmail) return { ok: false, error: "That recipient email address doesn't look right." };
    if (cleanEmail(r.recipientEmailAgain) !== recipientEmail) return { ok: false, error: "The two recipient email addresses don't match." };
    const day = text(r.sendOn, 10);
    if (day) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(`${day}T12:00:00Z`))) return { ok: false, error: "That send date doesn't look right." };
      const limit = new Date(`${today}T12:00:00Z`);
      limit.setUTCFullYear(limit.getUTCFullYear() + 1);
      if (day < today) return { ok: false, error: "The send date has already passed." };
      if (day > limit.toISOString().slice(0, 10)) return { ok: false, error: "The send date can be up to a year from now." };
      // Today means now.
      sendOn = day === today ? null : day;
    }
  } else {
    const m = (r.mailTo && typeof r.mailTo === "object" ? r.mailTo : {}) as Record<string, unknown>;
    const state = text(m.state, 2).toUpperCase();
    const zip = text(m.zip, 10);
    mailTo = { name: text(m.name, 80) || recipientName, line1: text(m.line1, 120), line2: text(m.line2, 120) || null, city: text(m.city, 80), state, zip };
    if (!mailTo.line1 || !mailTo.city) return { ok: false, error: "Add the street address and city to mail it to." };
    if (!/^[A-Z]{2}$/.test(state)) return { ok: false, error: "Use the two-letter state." };
    if (!/^\d{5}(-\d{4})?$/.test(zip)) return { ok: false, error: "That ZIP code doesn't look right." };
  }
  return { ok: true, purchase: { site, amountCents: amt.cents, delivery, recipientName, recipientEmail, fromName, message, sendOn, mailTo } };
}

// ─── paying for an order ────────────────────────────────────────────────────

export type PaymentPlan = {
  /** What the invoice coupon code takes off the items. */
  couponOffCents: number;
  /** What the certificates pay, in the order given (same length as input). */
  giftByCardCents: number[];
  giftAppliedCents: number;
  giftOnShippingCents: number;
  giftOnItemsCents: number;
  /** For Stripe: one amount-off coupon (code discount + certificate on
   *  items), and the shipping line after the certificate's share. */
  stripeAmountOffCents: number;
  stripeShippingCents: number;
  /** What the buyer's card is charged. 0 = Stripe collects no payment. */
  chargeCents: number;
};

/**
 * Works out who pays what for one order.
 *
 * - The coupon percent applies to merchandise only: never to shipping and
 *   never to a gift certificate being bought in the same order.
 * - Certificates pay for merchandise and shipping, never for another
 *   certificate. Shipping is paid first, because a Stripe coupon cannot
 *   lower the shipping line and the app lowers that line itself.
 * - Stripe refuses card payments under 50 cents. When the amount left over
 *   would be between 1 and 49 cents, the certificate pays a little less so
 *   the card is charged exactly 50 cents (the difference stays on the
 *   certificate).
 */
export function planPayment(input: {
  merchandiseCents: number;
  shippingCents: number;
  /** Gift certificates being bought in this order. */
  giftPurchaseCents: number;
  couponPercent: number | null;
  /** Spendable balance of each certificate applied, in the order to use. */
  cardBalancesCents: number[];
}): PaymentPlan {
  const merch = Math.max(0, Math.round(input.merchandiseCents));
  const shipping = Math.max(0, Math.round(input.shippingCents));
  const giftPurchase = Math.max(0, Math.round(input.giftPurchaseCents));
  const pct = input.couponPercent != null && input.couponPercent > 0 ? Math.min(100, input.couponPercent) : 0;
  const couponOff = Math.min(merch, Math.round((merch * pct) / 100));

  const payable = merch - couponOff + shipping;
  const balances = input.cardBalancesCents.map((b) => Math.max(0, Math.round(b)));
  let applied = Math.min(payable, balances.reduce((a, b) => a + b, 0));
  let charge = payable - applied + giftPurchase;
  if (charge > 0 && charge < STRIPE_MIN_CHARGE_CENTS) {
    const giveBack = Math.min(applied, STRIPE_MIN_CHARGE_CENTS - charge);
    applied -= giveBack;
    charge += giveBack;
  }

  const byCard: number[] = [];
  let left = applied;
  for (const b of balances) {
    const use = Math.min(b, left);
    byCard.push(use);
    left -= use;
  }

  const onShipping = Math.min(applied, shipping);
  const onItems = applied - onShipping;
  return {
    couponOffCents: couponOff,
    giftByCardCents: byCard,
    giftAppliedCents: applied,
    giftOnShippingCents: onShipping,
    giftOnItemsCents: onItems,
    stripeAmountOffCents: couponOff + onItems,
    stripeShippingCents: shipping - onShipping,
    chargeCents: charge,
  };
}
