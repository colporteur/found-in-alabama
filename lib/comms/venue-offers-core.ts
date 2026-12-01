// Offers buyers make on Whatnot and Mercari (Phase COMMS-5b), as read from
// those sites' own pages by the Chrome extension. Pure — see
// venue-offers-core.test.mts.
//
// Read only: the inbox shows each offer with what Todd's rule makes of it;
// answering it stays on the marketplace. Everything in an offer is text
// copied from a marketplace page: stored for Todd to read, never acted on.

import { createHash } from "node:crypto";

export const OFFER_VENUES = ["whatnot", "mercari"] as const;
export type OfferVenue = (typeof OFFER_VENUES)[number];
export const isOfferVenue = (v: unknown): v is OfferVenue => (OFFER_VENUES as readonly string[]).includes(String(v));

export const OFFER_PAGE: Record<OfferVenue, string> = {
  whatnot: "https://www.whatnot.com/dashboard/inventory/offers",
  mercari: "https://www.mercari.com/mypage/chat/selling/",
};

export type VenueOffer = {
  /** Stable for as long as the same buyer's same offer is on the page. */
  key: string;
  /** Mercari's item id; Whatnot's page has none. */
  itemRef: string | null;
  title: string | null;
  /** Whatnot names the buyer; Mercari's list doesn't. */
  buyer: string | null;
  amount: number;
  asking: number | null;
  expiresAt: Date | null;
};

const tidy = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const price = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) && n > 0 && n < 1_000_000 ? Math.round(n * 100) / 100 : null;
};

/** Midnight ending a US Central calendar day (CST/CDT handled by trying both). */
function endOfCentralDay(y: number, m: number, d: number): Date | null {
  for (const offset of [6, 5]) {
    const t = new Date(Date.UTC(y, m - 1, d, 23 + offset, 59, 0));
    const shown = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", hour: "numeric", hour12: false, day: "numeric" }).formatToParts(t);
    if (Number(shown.find((p) => p.type === "day")?.value) === d && Number(shown.find((p) => p.type === "hour")?.value) === 23) return t;
  }
  return null;
}

/** Whatnot shows a date ("12/31/2026"); Mercari a countdown ("Expires: 17h 10m"). */
export function parseExpiry(venue: OfferVenue, expText: unknown, now = new Date()): Date | null {
  const t = tidy(expText, 60);
  if (venue === "whatnot") {
    const m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (!m) return null;
    const [mo, d, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
    return mo >= 1 && mo <= 12 && d >= 1 && d <= 31 && y >= 2024 && y <= 2100 ? endOfCentralDay(y, mo, d) : null;
  }
  if (!/^expires/i.test(t)) return null;
  const days = Number(t.match(/(\d+)\s*d/i)?.[1] ?? 0);
  const hours = Number(t.match(/(\d+)\s*h/i)?.[1] ?? 0);
  const mins = Number(t.match(/(\d+)\s*m(?!o)/i)?.[1] ?? 0);
  const ms = ((days * 24 + hours) * 60 + mins) * 60_000;
  return ms > 0 && ms < 40 * 86400_000 ? new Date(now.getTime() + ms) : null;
}

/** What the extension posted, checked and cut down to what is kept. At most 60. */
export function cleanVenueOffers(venue: OfferVenue, raw: unknown, now = new Date()): VenueOffer[] {
  const out: VenueOffer[] = [];
  const seen = new Set<string>();
  for (const r of Array.isArray(raw) ? raw.slice(0, 60) : []) {
    if (!r || typeof r !== "object") continue;
    const o = r as Record<string, unknown>;
    const amount = price(o.amount);
    if (amount == null) continue;
    let key: string;
    let itemRef: string | null = null;
    let title: string | null = null;
    let buyer: string | null = null;
    if (venue === "whatnot") {
      buyer = tidy(o.user, 60) || null;
      title = tidy(o.title, 200) || null;
      if (!buyer || !title || !/^[\w.-]+$/.test(buyer)) continue;
      key = `wn|${buyer.toLowerCase()}|${createHash("sha1").update(title.toLowerCase()).digest("hex").slice(0, 12)}|${amount.toFixed(2)}`;
    } else {
      itemRef = tidy(o.itemId, 20);
      if (!/^m\d{6,16}$/.test(itemRef)) continue;
      key = `mc|${itemRef}|${amount.toFixed(2)}`;
    }
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ key, itemRef, title, buyer, amount, asking: price(o.listed), expiresAt: parseExpiry(venue, o.expText, now) });
  }
  return out;
}
