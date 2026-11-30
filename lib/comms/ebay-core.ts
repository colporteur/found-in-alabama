// Pure helpers for the eBay side of the customer inbox (Phase COMMS-1).
// No I/O here so the rules are unit-tested (ebay-core.test.mts).

export type EbayMessage = {
  messageId?: string;
  messageBody?: string;
  subject?: string;
  createdDate?: string;
  senderUsername?: string;
  recipientUsername?: string;
  readStatus?: boolean;
  messageMedia?: { mediaName?: string; mediaType?: string; mediaUrl?: string }[];
};

export type EbayConversation = {
  conversationId?: string;
  conversationStatus?: string;
  conversationTitle?: string;
  conversationType?: string;
  createdDate?: string;
  latestMessage?: EbayMessage;
  referenceId?: string;
  referenceType?: string;
  unreadCount?: number;
};

export type CaseState = "needs_reply" | "waiting" | "resolved";

export function sellerUsername(): string {
  return (process.env.EBAY_SELLER_USERNAME || "alabamacollects").trim().toLowerCase();
}

/** "out" when Todd (the seller account) wrote it. */
export function directionOf(m: EbayMessage, seller: string): "in" | "out" {
  return (m.senderUsername ?? "").trim().toLowerCase() === seller ? "out" : "in";
}

/** The buyer: whichever side of the message isn't the seller. */
export function otherParty(m: EbayMessage | undefined, seller: string): string | null {
  if (!m) return null;
  const s = (m.senderUsername ?? "").trim();
  const r = (m.recipientUsername ?? "").trim();
  if (s && s.toLowerCase() !== seller) return s;
  if (r && r.toLowerCase() !== seller) return r;
  return null;
}

export function parseDate(v: string | undefined | null): Date | null {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * Where a buyer thread should sit after a sync.
 *  - Newest message is the buyer's → needs_reply, unless Todd marked the
 *    case resolved AFTER that message arrived (he decided no reply is due).
 *  - Newest message is Todd's → waiting. This is also how a reply typed in
 *    the eBay app clears the case here.
 *  - A resolved case stays resolved until the buyer writes again.
 */
export function nextState(o: {
  current: CaseState | null;
  lastInboundAt: Date | null;
  lastOutboundAt: Date | null;
  resolvedAt: Date | null;
}): CaseState {
  const inAt = o.lastInboundAt?.getTime() ?? 0;
  const outAt = o.lastOutboundAt?.getTime() ?? 0;
  const resAt = o.resolvedAt?.getTime() ?? 0;
  if (!inAt && !outAt) return o.current ?? "needs_reply";
  if (inAt > outAt) return resAt >= inAt ? "resolved" : "needs_reply";
  return o.current === "resolved" ? "resolved" : "waiting";
}

/** eBay's own notices: only these subjects land in "Needs reply". */
const NOTICE_ATTENTION =
  /return request|not received|not as described|\bcase\b|\bdispute\b|payment dispute|on hold|removed|violat|restrict|suspend|policy|below standard|action (?:is )?(?:needed|required)|respond by|cancel(?:lation)? request|feedback/i;
const NOTICE_QUIET = /case (?:has been |was )?closed|return (?:is complete|approved)|refund issued/i;

export function noticeNeedsAttention(title: string | null | undefined): boolean {
  const t = title ?? "";
  return NOTICE_ATTENTION.test(t) && !NOTICE_QUIET.test(t);
}

/** Collapse whitespace and trim a body for the list preview. */
export function previewOf(body: string | null | undefined, max = 160): string | null {
  const t = (body ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  if (!t) return null;
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

export const REPLY_MAX = 2000;

/** Why a reply can't be sent, or null when it can. */
export function replyProblem(text: string): string | null {
  const t = text.trim();
  if (!t) return "The reply is empty.";
  if (t.length > REPLY_MAX) return `eBay allows ${REPLY_MAX} characters; this is ${t.length}.`;
  // eBay flags contact details as an attempt to sell off the site.
  if (/(?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}\b/.test(t)) return "The reply looks like it contains a phone number, which eBay flags.";
  if (/[\w.+-]+@[\w-]+\.[a-z]{2,}/i.test(t)) return "The reply contains an email address, which eBay flags.";
  return null;
}

/** eBay Standard Envelope labels carry an ESUS… number that USPS.com can't look up. */
export function isStandardEnvelope(tracking: string | null | undefined): boolean {
  return /^ESUS/i.test((tracking ?? "").trim());
}

/** Earliest day the 60-day feedback window can close, from the ship date. */
export function feedbackWindow(shippedAt: Date | null, now = new Date()): { closesNoEarlierThan: Date; daysLeftAtLeast: number } | null {
  if (!shippedAt) return null;
  const closes = new Date(shippedAt.getTime() + 60 * 86400_000);
  return { closesNoEarlierThan: closes, daysLeftAtLeast: Math.ceil((closes.getTime() - now.getTime()) / 86400_000) };
}
