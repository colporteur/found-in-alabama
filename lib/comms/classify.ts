// Customer-communication hub (Phase COMMS): sort a marketplace notification
// email into "needs Todd" vs noise, using only its sender and subject (plus
// the text body for amounts). No AI, no I/O — every rule below was written
// from real notifications sampled Nov 2026 (see classify.test.mts).
//
// What the sample showed about each venue's emails:
//   eBay      member messages carry the full text; cases/returns carry the
//             request id. The Message API is the primary source — email is
//             the backstop, so unrecognized eBay mail is treated as noise.
//   Mercari   chat emails carry the full message text; offers carry the amount.
//   Poshmark  message/comment emails carry NO text, only who + which
//             order/listing — the reply has to be read on Poshmark.
//   Depop     offers arrive by email with the amount; no DM emails were seen.
//   Whatnot   no buyer-message emails were seen at all.

export type CommsVenue = "ebay" | "mercari" | "poshmark" | "depop" | "whatnot" | "hip";

export type CommsKind =
  | "message" // a buyer wrote to Todd
  | "comment" // public comment on a listing (Poshmark)
  | "offer" // new offer or counteroffer — has a clock
  | "offer_reminder" // the venue nagging about an open offer
  | "offer_ended" // expired / retracted / accepted
  | "case" // return or item-not-received opened, or a deadline reminder
  | "case_update" // approved / refunded / closed
  | "warning" // listing removed, funds on hold, postage adjustment
  | "feedback"
  | "ship_reminder"
  | "shipment_status"
  | "payout"
  | "sale" // handled by lib/sales
  | "digest" // likes / closet summaries
  | "marketing"
  | "promo" // unrecognized Mercari promotion — kept in Activity in case the guess is wrong
  | "spam" // phishing sent through a marketplace's own messages
  | "unknown";

export type Classified = {
  venue: CommsVenue;
  kind: CommsKind;
  /** True when this should open or update a case in the inbox. */
  attention: boolean;
  /** Buyer handle, without the @. */
  username: string | null;
  title: string | null;
  amount: number | null;
  /** Hours the venue says remain (offers). */
  expiresInHours: number | null;
  /** Venue's own id: eBay item / return / request / case number, Poshmark order. */
  refId: string | null;
  refType: "item" | "return" | "inr" | "case" | "order" | null;
  /** A respond-by date the venue printed in the subject, as written. */
  deadlineText: string | null;
};

export type ClassifyInput = { from: string | null; subject: string | null; text?: string | null };

const ATTENTION: ReadonlySet<CommsKind> = new Set(["message", "comment", "offer", "case", "warning", "unknown"]);

function venueOf(from: string): CommsVenue | null {
  const d = from.toLowerCase().split("@").pop() ?? "";
  if (/(^|\.)ebay\.com$/.test(d)) return "ebay";
  if (/(^|\.)mercari\.com$/.test(d)) return "mercari";
  if (/(^|\.)poshmark\.com$/.test(d)) return "poshmark";
  if (/(^|\.)depop\.com$/.test(d)) return "depop";
  if (/(^|\.)whatnot\.com$/.test(d)) return "whatnot";
  if (/(^|\.)hippostcard\.com$/.test(d)) return "hip";
  return null;
}

/** Straight quotes, no zero-width marks (Poshmark pads titles with U+200E), single spaces. */
export function tidy(s: string | null | undefined): string {
  return (s ?? "")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[​-‏͏­﻿]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

const money = (s: string | undefined | null) => {
  if (!s) return null;
  const n = Number(s.replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
};

type Partial_ = Partial<Omit<Classified, "venue" | "attention">> & { kind: CommsKind };

function ebay(from: string, s: string): Partial_ {
  if (/@members\.ebay\.com$/i.test(from)) {
    const m = s.match(/^(\S+) sent a message about (.+?)(?: #(\d{9,14}))?$/);
    if (m) return { kind: "message", username: m[1], title: m[2], refId: m[3] ?? null, refType: m[3] ? "item" : null };
    const m2 = s.match(/^(\S+) has sent a message$/);
    return { kind: "message", username: m2?.[1] ?? null };
  }
  let m: RegExpMatchArray | null;
  if ((m = s.match(/new return request (\d+)/i))) return { kind: "case", refId: m[1], refType: "return" };
  if ((m = s.match(/opened an item not received request: Request (\d+)/i))) return { kind: "case", refId: m[1], refType: "inr" };
  if ((m = s.match(/please resolve this item not received request by (.+?): Request (\d+)/i)))
    return { kind: "case", refId: m[2], refType: "inr", deadlineText: m[1] };
  if ((m = s.match(/^Return (\d+): /i)) || (m = s.match(/return is complete: Return (\d+)/i)))
    return { kind: "case_update", refId: m[1], refType: "return" };
  if ((m = s.match(/^Case # ?(\d+)/i))) return { kind: /closed/i.test(s) ? "case_update" : "case", refId: m[1], refType: "case" };
  if (/processing your refund request/i.test(s)) return { kind: "case_update" };
  if (/funds are on hold/i.test(s)) return { kind: "warning" };
  if (/^Offer expired for /i.test(s) || /offer you received has been retracted/i.test(s)) return { kind: "offer_ended" };
  // Everything else eBay sends is covered by the API sync, not by email.
  return { kind: "marketing" };
}

/**
 * Mercari sends chats, offers AND promotions from hello.us.mercari.com, and
 * rewords the promotions weekly. Unrecognized mail from there is a promotion
 * unless its subject hints at a person, an order or a problem.
 */
const MERCARI_MAY_MATTER =
  /\b(?:chat\w*|messag\w*|offer\w*|repl(?:y|ies|ied)|respon\w*|question\w*|comment\w*|buyers?|orders?|returns?|refund\w*|cancel\w*|disputes?|claims?|cases?|issues?|problems?|account|sign-in|password|verif\w*|suspend\w*|restrict\w*|remov\w*|violat\w*|policy|prohibited|required|action needed|urgent)\b/i;

function mercari(from: string, s: string, text: string): Partial_ {
  let m: RegExpMatchArray | null;
  if ((m = s.match(/^You've got a chat message for (.+?)\.?$/i))) return { kind: "message", title: m[1], username: text.match(/Profile image (\S+)/)?.[1] ?? null };
  if ((m = s.match(/^Please respond to your chat about (.+?)\.?$/i))) return { kind: "message", title: m[1] };
  if ((m = s.match(/^You've received an offer for (.+?)\.?$/i))) return { kind: "offer", title: m[1] };
  if ((m = s.match(/^Accept or counter \$([\d,.]+) for (.+), ends in (\d+) hours?\.?$/i)))
    return { kind: "offer_reminder", amount: money(m[1]), title: m[2], expiresInHours: Number(m[3]) };
  if ((m = s.match(/^Your (?:package has arrived|item is on its way): (.+)$/i))) return { kind: "shipment_status", title: m[1] };
  if ((m = s.match(/^You've been rated: (.+)$/i))) return { kind: "feedback", title: m[1] };
  if ((m = s.match(/^You've been paid: (.+)$/i))) return { kind: "payout", title: m[1] };
  if ((m = s.match(/^You've made a sale: (.+)$/i))) return { kind: "sale", title: m[1] };
  if (/cost adjustment/i.test(s)) return { kind: "warning" };
  if (/balance is calling/i.test(s)) return { kind: "marketing" };
  if (/^Your direct deposit is being processed/i.test(s)) return { kind: "payout" };
  if (/@hello\.us\.mercari\.com$/i.test(from) && !MERCARI_MAY_MATTER.test(s)) return { kind: "promo" };
  return { kind: "unknown" };
}

function poshmark(from: string, s: string, text: string): Partial_ {
  let m: RegExpMatchArray | null;
  if ((m = s.match(/^New message from @(\S+)$/i)))
    return { kind: "message", username: m[1], refId: text.match(/Order Number ([0-9a-f]{24})/i)?.[1] ?? null, refType: "order" };
  if ((m = s.match(/^@(\S+) left you a comment on (.+)$/i))) return { kind: "comment", username: m[1], title: m[2] };
  if ((m = s.match(/^New buyer (?:counter)?offer on (.+) from @(\S+)$/i)))
    return { kind: "offer", title: m[1], username: m[2], amount: money(text.match(/New Offer \$([\d,.]+)/i)?.[1]) };
  if (/^Reminder to ship your Poshmark order/i.test(s)) return { kind: "ship_reminder" };
  if ((m = s.match(/^Thank you for shipping (.+)$/i))) return { kind: "shipment_status", title: m[1] };
  if (/\b(?:has been|was) delivered\b|\bis on its way\b|\bin transit\b/i.test(s)) return { kind: "shipment_status" };
  if (/\byour earnings\b|\bearnings (?:are|is) (?:now )?(?:available|redeemable)\b/i.test(s)) return { kind: "payout" };
  if (/has been removed per/i.test(s)) return { kind: "warning", title: s.match(/listing "(.+?)"/)?.[1] ?? null };
  if (/your closet has .*(likes|comments?)/i.test(s)) return { kind: "digest" };
  if (/just sold to @/i.test(s)) return { kind: "sale" };
  if (/direct deposit/i.test(s)) return { kind: "payout" };
  // Five stars only: a lower rating is worth Todd's eye.
  if ((m = s.match(/^@(\S+) gave you a 5-star rating$/i))) return { kind: "feedback", username: m[1] };
  if (/^Shipping label for Poshmark sale /i.test(s)) return { kind: "sale" };
  if (/inactive listings/i.test(s)) return { kind: "marketing" };
  // support@ and orders@ are transactional; info@ is mostly promotions.
  return { kind: /^info@/i.test(from) ? "marketing" : "unknown" };
}

function depop(from: string, s: string, text: string): Partial_ {
  let m: RegExpMatchArray | null;
  if ((m = s.match(/^@(\S+) (?:made you an offer|has sent you a counter offer)$/i)))
    return { kind: "offer", username: m[1], amount: money(text.match(/offer of \$([\d,.]+)/i)?.[1]), expiresInHours: Number(text.match(/You have (\d+) hours/i)?.[1]) || null };
  if (/removed your listing/i.test(s)) return { kind: "warning" };
  if ((m = s.match(/^Your sale to @(\S+) was delivered$/i))) return { kind: "shipment_status", username: m[1] };
  if (/\bship\b/i.test(s)) return { kind: /^sold@/i.test(from) ? "sale" : "ship_reminder" };
  if (/^sold@/i.test(from)) return { kind: "sale" };
  return { kind: "unknown" };
}

/**
 * A member posing as the marketplace: "your account has been suspended,
 * follow this link". Needs both the claim and the push to act on it, so a
 * buyer's ordinary message is never caught.
 */
function isAccountPhish(text: string): boolean {
  return (
    /\byour account (?:has been|is|was|will be) (?:temporarily |permanently )?(?:suspended|locked|restricted|limited|blocked|disabled|deactivated)\b/i.test(text) &&
    /\b(?:(?:follow|click|open|use) (?:on )?(?:the|this) (?:link|form)|copy this \w+ into your browser|(?:update|verify|confirm) your (?:information|account|identity|details))\b/i.test(text)
  );
}

function hip(from: string, s: string, text: string): Partial_ {
  if (/^newsletter@/i.test(from)) return { kind: "marketing" };
  let m: RegExpMatchArray | null;
  if ((m = s.match(/^New Offer on (.+)$/i))) return { kind: "offer", title: m[1].replace(/\.\.\.$/, "") };
  if (/^You Accepted an Offer/i.test(s)) return { kind: "offer_ended" };
  if (/^Sale Notification/i.test(s) || /^(?:\S+ )?New sale: order #\d+/i.test(s)) return { kind: "sale" };
  if (/^(?:\S+ )?New message: /i.test(s) && isAccountPhish(text)) return { kind: "spam" };
  if (/for you to browse|sale events/i.test(s)) return { kind: "marketing" };
  return { kind: "unknown" };
}

/** Null when the sender isn't a marketplace this hub watches. */
export function classifyNotification(e: ClassifyInput): Classified | null {
  const from = (e.from ?? "").trim();
  const venue = venueOf(from);
  if (!venue) return null;
  const s = tidy(e.subject);
  const text = tidy(e.text);
  let p: Partial_;
  if (venue === "ebay") p = ebay(from, s);
  else if (venue === "mercari") p = mercari(from, s, text);
  else if (venue === "poshmark") p = poshmark(from, s, text);
  else if (venue === "depop") p = depop(from, s, text);
  else if (venue === "hip") p = hip(from, s, text);
  else p = { kind: /^orders@/i.test(from) ? "sale" : "marketing" }; // whatnot
  return {
    venue,
    attention: ATTENTION.has(p.kind),
    username: p.username ?? null,
    title: p.title ? tidy(p.title) : null,
    amount: p.amount ?? null,
    expiresInHours: p.expiresInHours ?? null,
    refId: p.refId ?? null,
    refType: p.refType ?? null,
    deadlineText: p.deadlineText ?? null,
    kind: p.kind,
  };
}
