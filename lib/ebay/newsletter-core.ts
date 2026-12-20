// eBay Store newsletters — the rules, with no database and no network, so
// they can be unit-tested. Used by lib/ebay/newsletters.ts and the editor.
//
// Todd's decisions (Dec 19, 2026):
//  - Newsletters are created on eBay only when he approves one.
//  - "Just in" = first listed in the last 30 days. A Nifty recreate is never
//    new; older stock may appear only when labelled as such.
//  - No website addresses, phone numbers or email addresses (eBay's rules).
//  - Nothing is ever sent "now": every newsletter is scheduled ahead, so
//    there is time to look at it on eBay and cancel.

import type { EmailCampaignType } from "./email-campaigns-core";

// eBay's limits (the same numbers as in email-campaigns-core; repeated here
// so this file has no runtime imports and its tests run on their own).
const SUBJECT_MAX = 70;
const MESSAGE_MAX = 1000;

export const JUST_IN_DAYS = 30;
/** eBay sends a buyer at most one store newsletter every 14 days. */
export const MIN_DAYS_BETWEEN = 14;
/** How far ahead an approved newsletter is scheduled, at the least. */
export const MIN_LEAD_HOURS = 24;
/** The default: two days ahead, mid-morning Central. */
export const DEFAULT_LEAD_DAYS = 2;

/** Types the studio can build today. The discount types come later. */
export const STUDIO_TYPES = ["ITEM_SHOWCASE", "WELCOME"] as const;
export type StudioType = (typeof STUDIO_TYPES)[number];

export type NewsletterStatus = "draft" | "scheduled" | "cancelled" | "failed";

export type NewsletterDraft = {
  type: EmailCampaignType;
  subject: string;
  message: string;
  audienceCodes: string[];
  /** eBay item numbers, in the order to show. Empty for a Welcome. */
  itemIds: string[];
  /** Store category for an automatic (Welcome) selection. */
  categoryId?: string | null;
  scheduleAt: Date | null;
};

// eBay refused a 12-item haul issue on Dec 19, 2026 (error 35210, "itemIds
// size exceeds maximum"). Its guide gives 10 for the other manual types and
// no number for this one, so 10 is used here until eBay says otherwise.
export const ITEM_LIMITS: Record<StudioType, { min: number; max: number }> = {
  ITEM_SHOWCASE: { min: 4, max: 10 },
  WELCOME: { min: 0, max: 0 },
};

export const DEFAULT_AUDIENCE: Record<StudioType, string[]> = {
  ITEM_SHOWCASE: ["ALL_SUBSCRIBERS"],
  WELCOME: ["NEW_SUBSCRIBERS"],
};

const PHONE = /(?:\+?1[\s.-]?)?\(?\b\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}\b/;
const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/;
const URL_LIKE = /\b(?:https?:\/\/|www\.)\S+|\b[\w-]+\.(?:com|net|org|shop|store|co|us|biz|info)\b/i;
const TAG = /<[^>]+>/;

/** Things eBay does not allow in a newsletter, found in one piece of text. */
export function forbiddenIn(text: string): string[] {
  const out: string[] = [];
  if (URL_LIKE.test(text)) out.push("a website address");
  if (EMAIL.test(text)) out.push("an email address");
  if (PHONE.test(text)) out.push("a phone number");
  return out;
}

/** Words that would call something new. Checked when older stock is included. */
const NEW_WORDS = /\b(?:new(?:ly)?|just (?:in|listed|arrived)|fresh|latest)\b/i;

export type DraftProblem = { field: "subject" | "message" | "items" | "audience" | "schedule"; text: string };

/**
 * Everything wrong with a draft, in plain words. An empty list means it may
 * be scheduled. `olderItemCount` is how many chosen items are not Just in.
 */
export function draftProblems(
  d: NewsletterDraft,
  opts: { now?: Date; olderItemCount?: number; olderTitles?: string[] } = {}
): DraftProblem[] {
  const now = opts.now ?? new Date();
  const problems: DraftProblem[] = [];
  const subject = d.subject.trim();
  const message = d.message.trim();

  if (!subject) problems.push({ field: "subject", text: "The subject is empty." });
  if (subject.length > SUBJECT_MAX)
    problems.push({ field: "subject", text: `The subject is ${subject.length} characters; eBay allows ${SUBJECT_MAX}.` });
  if (!message) problems.push({ field: "message", text: "The message is empty." });
  if (message.length > MESSAGE_MAX)
    problems.push({ field: "message", text: `The message is ${message.length} characters; eBay allows ${MESSAGE_MAX}.` });
  for (const [field, text] of [["subject", subject], ["message", message]] as const) {
    for (const what of forbiddenIn(text)) problems.push({ field, text: `The ${field} contains ${what}. eBay does not allow that.` });
  }
  if (TAG.test(message))
    problems.push({ field: "message", text: "The message contains HTML tags. Plain text only until eBay's handling of formatting is confirmed." });

  const limits = ITEM_LIMITS[d.type as StudioType];
  if (!limits) {
    problems.push({ field: "items", text: "This newsletter type cannot be built here yet." });
  } else {
    const ids = d.itemIds;
    if (new Set(ids).size !== ids.length) problems.push({ field: "items", text: "An item is chosen twice." });
    if (ids.some((id) => !/^\d{9,14}$/.test(id))) problems.push({ field: "items", text: "An item number does not look like an eBay item number." });
    if (ids.length < limits.min) problems.push({ field: "items", text: `Choose at least ${limits.min} items.` });
    if (ids.length > limits.max)
      problems.push({ field: "items", text: limits.max === 0 ? "A Welcome newsletter picks its own items; none can be chosen." : `Choose at most ${limits.max} items.` });
  }
  if (d.type === "WELCOME" && !d.categoryId)
    problems.push({ field: "items", text: "Choose the store category the Welcome newsletter shows items from." });

  const older = opts.olderItemCount ?? 0;
  if (older > 0) {
    const said = [subject, message].map((t) => t.match(NEW_WORDS)?.[0]).find(Boolean);
    if (said) {
      const names = (opts.olderTitles ?? []).slice(0, 3).map((t) => `"${clip(t, 60)}"`).join(", ");
      problems.push({
        field: "items",
        text:
          `The wording says "${said}", but ${older === 1 ? "one chosen item was" : `${older} chosen items were`} first listed more than ${JUST_IN_DAYS} days ago` +
          `${names ? ` (${names}${older > 3 ? ", …" : ""})` : ""}. ` +
          `Either untick ${older === 1 ? "it" : "them"} below (marked "Older stock"), or reword so nothing is called new.`,
      });
    }
  }

  if (d.audienceCodes.length === 0) problems.push({ field: "audience", text: "Choose who it goes to." });

  if (!d.scheduleAt) {
    problems.push({ field: "schedule", text: "Choose a send time." });
  } else if (d.scheduleAt.getTime() < now.getTime() + MIN_LEAD_HOURS * 3_600_000) {
    problems.push({ field: "schedule", text: `The send time must be at least ${MIN_LEAD_HOURS} hours from now, so there is time to look at it on eBay first.` });
  }
  return problems;
}

/** Two days ahead at 10:00 am US Central (16:00 UTC in winter, 15:00 in summer). */
export function defaultScheduleAt(now: Date = new Date()): Date {
  const d = new Date(now.getTime() + DEFAULT_LEAD_DAYS * 86_400_000);
  const month = d.getUTCMonth(); // rough daylight-saving guess; Todd can change the time
  const summer = month >= 3 && month <= 9;
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), summer ? 15 : 16, 0, 0));
}

/**
 * Another newsletter too close to this one. Welcomes are left out: they go
 * to each new subscriber once, on eBay's own timing.
 */
export function tooCloseTo<T extends { type: string; status: string; scheduleAt: Date | null }>(
  scheduleAt: Date,
  others: T[]
): T | null {
  const window = MIN_DAYS_BETWEEN * 86_400_000;
  for (const o of others) {
    if (o.type === "WELCOME" || o.status !== "scheduled" || !o.scheduleAt) continue;
    if (Math.abs(o.scheduleAt.getTime() - scheduleAt.getTime()) < window) return o;
  }
  return null;
}

/** eBay wants whole seconds: 2023-05-20T03:13:35Z. */
export function ebayTime(d: Date): string {
  return d.toISOString().replace(/\.\d{3}Z$/, "Z");
}

/**
 * The body for eBay's createEmailCampaign. Throws rather than build one with
 * no send time: without a scheduleDate eBay sends at once.
 */
export function campaignPayload(d: NewsletterDraft, now: Date = new Date()): Record<string, unknown> {
  if (!d.scheduleAt || d.scheduleAt.getTime() <= now.getTime())
    throw new Error("Refusing to build a newsletter with no future send time.");
  const base: Record<string, unknown> = {
    emailCampaignType: d.type,
    audienceCodes: d.audienceCodes,
    subject: d.subject.trim(),
    personalizedMessage: d.message.trim(),
    scheduleDate: ebayTime(d.scheduleAt),
  };
  if (d.type === "WELCOME") {
    // eBay picks the items. HIGHEST_PRICED keeps the "newly listed" sort,
    // which is full of Nifty recreates, out of the Welcome.
    return { ...base, itemSelectMode: "AUTO", categoryType: "STORE", categoryId: d.categoryId, sort: "HIGHEST_PRICED" };
  }
  return { ...base, itemSelectMode: "MANUAL", itemIds: d.itemIds };
}

export type HaulForCopy = { title: string; location: string | null; excerpt: string; justInCount: number };

function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  return cut.slice(0, Math.max(cut.lastIndexOf(" "), max - 20)).replace(/[\s,;:.-]+$/, "") + "…";
}

/** A first draft for a haul issue, from the journal post's own words. Todd edits it. */
export function composeHaulCopy(h: HaulForCopy): { subject: string; message: string } {
  const title = h.title.replace(/[.!]+$/, "");
  // Don't say the place twice ("Just in from Talladega, Alabama: … from a Talladega sale").
  const city = h.location?.split(",")[0].trim().toLowerCase();
  const where = h.location && !(city && title.toLowerCase().includes(city)) ? ` from ${h.location}` : "";
  let subject = `Just in${where}: ${title}`;
  if (subject.length > SUBJECT_MAX) subject = `Just in: ${title}`;
  subject = clip(subject, SUBJECT_MAX);
  const message = [
    h.excerpt.trim(),
    `${h.justInCount} pieces from this haul are listed so far, and a few are shown here. Everything in this note was listed for the first time in the last ${JUST_IN_DAYS} days.`,
    "Thanks for following along. — Todd, Alabama Collects",
  ]
    .filter(Boolean)
    .join("\n\n");
  return { subject, message: clip(message, MESSAGE_MAX) };
}

export const WELCOME_COPY = {
  subject: "Welcome to Alabama Collects",
  message: [
    "Thanks for signing up. I'm Todd, a United Methodist pastor in Lineville, Alabama, and this store is where my estate sale, auction and thrift store finds end up.",
    "There are three shelves here. Found in Alabama is home-state books, photographs, postcards and college pieces. The Ephemeral State is old paper from all fifty states. Revelry & Reverence is records, CDs, movies, sheet music, hymnals, Bibles and theology.",
    "You'll hear from me about twice a month, when a haul has been listed or older stock goes on sale.",
  ].join("\n\n"),
};
