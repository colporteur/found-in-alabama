// The inbox's Junk button (JUNK-1): turn one notice's subject into a filter,
// and test new notices against the filters. Pure — see junk-core.test.mts.
//
// A pattern is a tidied subject with * where the wording varies from one
// notice to the next (amounts, dates, order numbers, @handles, quoted titles).
// It has to match the whole subject.

import { tidy } from "./classify";

export type JunkRule = { id: string; venue: string; /** "" = any sender at that marketplace. */ sender: string; pattern: string };

/** Case kinds a filter may act on: marketplace notices, never a buyer. */
export const FILTER_KINDS: ReadonlySet<string> = new Set(["other", "ebay_notice"]);
/** Case kinds that can be marked junk at all. Offers have Decline; We buy submissions have their own board. */
export const JUNK_KINDS: ReadonlySet<string> = new Set(["other", "ebay_notice", "warning", "message", "comment"]);

/**
 * Notices no filter ever hides, whatever its pattern: ones with a deadline or
 * money riding on them, and ones that carry a buyer's words or offer.
 */
const PROTECTED: RegExp[] = [
  /\b(?:return|refund|cancel(?:l?ation)?|not received|not as described) request\b/i,
  /\brequest(?: is)? still open\b/i,
  /\bopened an? .*\b(?:request|case|dispute)\b/i,
  /\bcase ?#? ?\d/i,
  /\b(?:payment )?dispute|chargeback/i,
  /\bon hold\b/i,
  /\baction (?:is )?(?:needed|required)\b|\brespond by\b|\bplease (?:respond|resolve)\b/i,
  /\bwants to (?:cancel|return)\b/i,
  /\b(?:suspend|restrict)(?:ed|ion)?\b/i,
  /\b(?:new|sent you an?|made you an?|received an?|left you an?|have an?|you've got an?) (?:chat |counter ?)?(?:message|offer|comment)\b/i,
];

export function isProtected(subject: string | null | undefined): boolean {
  const s = tidy(subject);
  return PROTECTED.some((re) => re.test(s));
}

/** Lower case, no emoji or end punctuation, single spaces. Leaves * alone. */
export function normSubject(s: string | null | undefined): string {
  return tidy(s)
    .toLowerCase()
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}\u{1F1E6}-\u{1F1FF}\u{1F3FB}-\u{1F3FF}]/gu, " ")
    .replace(/[†‡]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[\s:,.!-]+|[\s.!]+$/g, "")
    .slice(0, 300);
}

/** Todd's own names, which marketplaces drop into subjects. */
const OWN_NAME = /\b(?:todd|alabamacollects|colporteur|theephemeralstate)\b/g;
const MONTH = /\b(?:january|february|april|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)\b|\b(?:march|may)(?= \d)/g;

/** The filter for one subject: its own wording, with the parts that vary opened up. */
export function patternFrom(subject: string | null | undefined): string {
  return tidyPattern(
    normSubject(subject)
      .replace(/"[^"]*"/g, '"*"')
      .replace(/(^|\s)@\S+/g, "$1*")
      .replace(OWN_NAME, "*")
      .replace(MONTH, "*")
      // A star rating is the point of the notice, not a detail of it.
      .replace(/[$€£]?\d[\d,.:/-]*\d%?|[$€£]?\d%?(?![\d]*[- ]star)/g, "*")
  );
}

/** One form for a pattern, however it was typed. */
export function tidyPattern(p: string): string {
  return normSubject(p).replace(/\*(?:[\s*]*\*)+/g, "*");
}

/** Why a pattern can't be a filter, or null when it can. */
export function patternProblem(pattern: string): string | null {
  const p = tidyPattern(pattern);
  const words = p.split(/[^\p{L}']+/u).filter((w) => w.length > 1);
  if (words.length < 3 || words.join("").length < 10) return "Too little fixed wording: it would catch unrelated mail.";
  if ((p.match(/\*/g) ?? []).length > 8) return "Too many wildcards.";
  if (isProtected(p.replace(/\*/g, "1"))) return "Notices like this can carry a deadline, money or a buyer's words, so they are never filtered.";
  return null;
}

/** Whole-subject match; * stands for any run of characters. Linear, whatever the pattern. */
export function matches(pattern: string, subject: string | null | undefined): boolean {
  const s = normSubject(subject);
  const parts = pattern.split("*");
  if (parts.length === 1) return s === pattern;
  const first = parts[0];
  const last = parts[parts.length - 1];
  if (s.length < first.length + last.length || !s.startsWith(first) || !s.endsWith(last)) return false;
  let at = first.length;
  const end = s.length - last.length;
  for (const part of parts.slice(1, -1)) {
    const i = s.indexOf(part, at);
    if (i < 0 || i + part.length > end) return false;
    at = i + part.length;
  }
  return true;
}

export function findRule<R extends JunkRule>(rules: R[], n: { venue: string; sender: string | null; subject: string | null }): R | null {
  if (!rules.length || isProtected(n.subject)) return null;
  const sender = (n.sender ?? "").trim().toLowerCase();
  return rules.find((r) => r.venue === n.venue && (!r.sender || r.sender === sender) && matches(r.pattern, n.subject)) ?? null;
}
