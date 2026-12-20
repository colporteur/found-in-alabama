// Pure pieces of the eBay Store newsletter client (no database, no network),
// kept apart so they can be unit-tested. See email-campaigns.ts.

export const EMAIL_CAMPAIGN_TYPES = [
  "WELCOME",
  "ITEM_SHOWCASE",
  "SALE_EVENT",
  "ORDER_DISCOUNT",
  "COUPON",
  "VOLUME_PRICING",
] as const;
export type EmailCampaignType = (typeof EMAIL_CAMPAIGN_TYPES)[number];

/** What Seller Hub calls each type. */
export const EMAIL_CAMPAIGN_LABELS: Record<EmailCampaignType, string> = {
  WELCOME: "Welcome",
  ITEM_SHOWCASE: "New products & collections",
  SALE_EVENT: "Sale event & markdown",
  ORDER_DISCOUNT: "Order discount",
  COUPON: "Coupon",
  VOLUME_PRICING: "Volume pricing",
};

/** eBay's limits on the two text fields every campaign needs. */
export const SUBJECT_MAX = 70;
export const MESSAGE_MAX = 1000;

export type CheckResult = {
  /** What was asked, in plain words. */
  label: string;
  /** Path + query sent (no host, no token). */
  request: string;
  ok: boolean;
  status: number | null;
  /** Parsed reply when it was JSON, otherwise the text. */
  body: unknown;
  /** Short reason when it failed. */
  error?: string;
};

/** Query spellings to try for the campaign list, most likely first.
 *  eBay's reference gives `q=campaignType:WELCOME,ITEM_SHOWCASE` and says a
 *  type is required; it also has errors for a missing limit, offset and
 *  marketplace, so those are tried too. */
export function campaignListQueries(type: EmailCampaignType): string[] {
  return [
    `q=campaignType:${type}&limit=50&offset=0`,
    `q=campaignType:${type}`,
    `q=campaignType:${type}&q=marketplaceId:EBAY_US&limit=50&offset=0`,
    `q=campaignType:${type}&marketplaceId=EBAY_US&limit=50&offset=0`,
    `q=${encodeURIComponent(`campaignType:${type}`)}&limit=50&offset=0`,
  ];
}

/** Report window as eBay's UTC timestamps, milliseconds included (eBay's own
 *  example is 2022-11-01T19:09:02.768Z): the last `days` days up to `now`. */
export function reportWindow(days: number, now: Date = new Date()): { startDate: string; endDate: string } {
  return {
    startDate: new Date(now.getTime() - days * 86_400_000).toISOString(),
    endDate: now.toISOString(),
  };
}

/** Report queries to try, most likely first. eBay answered the plain
 *  "90 days up to this instant" window with error 35703 (start later than
 *  end) on Dec 19, 2026, so this also tries unencoded dates, a window that
 *  ends at the start of today, and a shorter one. */
export function reportQueries(days: number, now: Date = new Date()): string[] {
  const day = 86_400_000;
  const midnight = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const iso = (d: Date) => d.toISOString();
  const pair = (start: Date, end: Date, encode: boolean) => {
    const f = encode ? encodeURIComponent : (x: string) => x;
    return `startDate=${f(iso(start))}&endDate=${f(iso(end))}`;
  };
  return [
    pair(new Date(now.getTime() - days * day), now, false),
    pair(new Date(midnight.getTime() - days * day), midnight, false),
    pair(new Date(midnight.getTime() - days * day), midnight, true),
    pair(new Date(midnight.getTime() - 30 * day), new Date(midnight.getTime() - day), false),
  ];
}

/** eBay's own words for a failed call: "35303: The query string q is malformed." */
export function ebayErrorText(body: unknown): string {
  const errors = firstArray(body, ["errors"]);
  return errors
    .map((e) => [e.errorId, e.longMessage || e.message].filter(Boolean).join(": "))
    .filter(Boolean)
    .join(" · ");
}

/** Pull the list out of a reply whatever eBay named it. */
export function firstArray(body: unknown, keys: string[]): Record<string, unknown>[] {
  if (!body || typeof body !== "object") return [];
  for (const k of keys) {
    const v = (body as Record<string, unknown>)[k];
    if (Array.isArray(v)) return v as Record<string, unknown>[];
  }
  return [];
}
