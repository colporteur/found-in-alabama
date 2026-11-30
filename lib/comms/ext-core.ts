// Pure rules for the Chrome-extension side of the customer inbox (Phase
// COMMS-4): what the extension read from Depop / Poshmark / Whatnot pages,
// and the replies queued for it to send. No I/O — see ext-core.test.mts.
//
// The extension hands over plain text copied from Todd's own signed-in
// tabs. Buyer text is untrusted: it is stored and shown, never acted on.

import { createHash } from "node:crypto";

/** Venues the extension can read conversations on. */
export const READ_VENUES = ["depop", "poshmark", "whatnot"] as const;
/** Venues a queued reply can be carried to (Mercari: fill the box only). */
export const SEND_VENUES = ["depop", "poshmark", "whatnot", "mercari"] as const;
export type ReadVenue = (typeof READ_VENUES)[number];

export const isReadVenue = (v: unknown): v is ReadVenue => (READ_VENUES as readonly string[]).includes(String(v));
export const isSendVenue = (v: unknown): boolean => (SEND_VENUES as readonly string[]).includes(String(v));

/** Poshmark's comment box takes 500 characters, less the "@buyer " put in front. */
export function replyLimit(venue: string): number {
  return venue === "poshmark" ? 470 : 1000;
}

export type ExtListItem = {
  key: string;
  user: string;
  preview: string;
  timeText: string;
  url: string;
  title?: string | null;
  refType?: string | null;
  refId?: string | null;
  /** Poshmark: the list row IS the buyer's comment, in full. */
  isMessage?: boolean;
};

export type ExtMessage = { dir: "in" | "out"; body: string; sender?: string | null; timeText?: string | null; dayText?: string | null };

export type ExtThread = {
  key: string;
  user: string;
  url?: string | null;
  title?: string | null;
  refType?: string | null;
  refId?: string | null;
  canReply?: boolean;
  /** Oldest first. */
  messages: ExtMessage[];
};

const squash = (s: string | null | undefined) => String(s ?? "").replace(/\s+/g, " ").trim();
const clip = (s: unknown, n: number) => String(s ?? "").slice(0, n);

const KEY = /^(?:dm\|[\w.-]{1,80}|pm\|l\|[0-9a-f]{24}\|[\w.-]{1,60}|pm\|b\|[0-9a-f]{24})$/i;
const HOSTS: Record<ReadVenue, RegExp> = {
  depop: /^https:\/\/www\.depop\.com\//,
  poshmark: /^https:\/\/poshmark\.com\//,
  whatnot: /^https:\/\/www\.whatnot\.com\//,
};

/** Only a link to the venue's own site is kept as the case's "open" link. */
export function safeUrl(venue: ReadVenue, url: unknown): string | null {
  const u = clip(url, 400);
  return HOSTS[venue].test(u) ? u : null;
}

export function cleanListItems(venue: ReadVenue, raw: unknown): ExtListItem[] {
  if (!Array.isArray(raw)) return [];
  const out: ExtListItem[] = [];
  for (const r of raw.slice(0, 120) as Record<string, unknown>[]) {
    const key = clip(r?.key, 120);
    const user = squash(clip(r?.user, 80));
    const url = safeUrl(venue, r?.url);
    if (!KEY.test(key) || !user || !url) continue;
    out.push({
      key: key.toLowerCase(),
      user,
      preview: clip(r.preview, 4000).trim(),
      timeText: squash(clip(r.timeText, 40)),
      url,
      title: squash(clip(r.title, 200)) || null,
      refType: r.refType === "listing" || r.refType === "bundle" ? r.refType : null,
      refId: /^[0-9a-f]{24}$/i.test(String(r.refId ?? "")) ? String(r.refId) : null,
      isMessage: venue === "poshmark" && r.isMessage === true,
    });
  }
  return out;
}

export function cleanThread(venue: ReadVenue, raw: unknown): ExtThread | null {
  const r = raw as Record<string, unknown> | null;
  const key = clip(r?.key, 120).toLowerCase();
  const user = squash(clip(r?.user, 80));
  if (!r || !KEY.test(key) || !user || !Array.isArray(r.messages)) return null;
  const messages: ExtMessage[] = [];
  for (const m of (r.messages as Record<string, unknown>[]).slice(-200)) {
    const body = clip(m?.body, 8000).trim();
    if (!body || (m.dir !== "in" && m.dir !== "out")) continue;
    messages.push({ dir: m.dir, body, sender: squash(clip(m.sender, 80)) || null, timeText: squash(clip(m.timeText, 40)) || null, dayText: squash(clip(m.dayText, 40)) || null });
  }
  return {
    key,
    user,
    url: safeUrl(venue, r.url),
    title: squash(clip(r.title, 200)) || null,
    refType: r.refType === "listing" || r.refType === "bundle" ? r.refType : null,
    refId: /^[0-9a-f]{24}$/i.test(String(r.refId ?? "")) ? String(r.refId) : null,
    canReply: r.canReply !== false,
    messages,
  };
}

/**
 * Ids for a conversation's messages that come out the same on every read.
 * The pages give no message ids and only rough times, so a message is known
 * by who said it and how it starts, plus a count for exact repeats.
 */
export function messageIds(messages: ExtMessage[]): string[] {
  const seen = new Map<string, number>();
  return messages.map((m) => {
    const h = createHash("sha1").update(`${m.dir}|${squash(m.body).slice(0, 80).toLowerCase()}`).digest("hex").slice(0, 16);
    const n = (seen.get(h) ?? 0) + 1;
    seen.set(h, n);
    return `ext:${h}:${n}`;
  });
}

/** What the list said last time; a change means "read the conversation again". */
export function listSig(venue: ReadVenue, it: { preview: string; timeText: string }): string {
  // Poshmark's times are relative ("2 days ago") and change by themselves.
  const base = squash(it.preview).slice(0, 160).toLowerCase() + (venue === "poshmark" ? "" : `|${it.timeText}`);
  return createHash("sha1").update(base).digest("hex").slice(0, 16);
}

// ── Times ────────────────────────────────────────────────────────────────
// The pages show wall-clock times for whoever is looking: Todd, US Central.

const ZONE = "America/Chicago";
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** Central wall-clock → the instant it names. */
export function centralToDate(y: number, mo: number, d: number, h = 12, mi = 0): Date {
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: ZONE, hour12: false, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(new Date(guess));
  const p = Object.fromEntries(parts.map((x) => [x.type, Number(x.value)])) as Record<string, number>;
  const shown = Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute);
  return new Date(guess + (guess - shown));
}

function centralParts(now: Date): { y: number; mo: number; d: number } {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const p = Object.fromEntries(parts.map((x) => [x.type, Number(x.value)])) as Record<string, number>;
  return { y: p.year, mo: p.month, d: p.day };
}

function clock(s: string): { h: number; mi: number } | null {
  const m = s.match(/\b(\d{1,2}):(\d{2})\s*([ap])\.?m\.?/i);
  if (!m) return null;
  let h = Number(m[1]) % 12;
  if (m[3].toLowerCase() === "p") h += 12;
  return { h, mi: Number(m[2]) };
}

/**
 * Best reading of a venue's time text, or null when it says nothing usable.
 *   Depop    list "28/11/2026"; conversation day "4 Oct 2026 2:12 PM" + "2:12 PM"
 *   Poshmark "5 mins ago", "3 hours ago", "2 days ago", "Nov 21"
 *   Whatnot  list "11/2/26"; conversation "Nov 2, 7:26 AM"
 */
export function parseVenueTime(venue: string, timeText: string | null | undefined, dayText: string | null | undefined, now = new Date()): Date | null {
  const t = squash(timeText);
  const day = squash(dayText);
  const s = `${day} ${t}`.trim();
  if (!s) return null;
  const today = centralParts(now);
  const at = clock(t) ?? clock(day);

  let m = s.match(/\b(\d+)\s*(sec|min|hour|hr|day|week)s?\s+ago\b/i);
  if (m) {
    const unit = m[2].toLowerCase();
    const ms = unit === "sec" ? 1000 : unit === "min" ? 60_000 : unit === "hour" || unit === "hr" ? 3600_000 : unit === "day" ? 86400_000 : 7 * 86400_000;
    return new Date(now.getTime() - Number(m[1]) * ms);
  }
  if (/\bjust now\b/i.test(s)) return now;
  if (/\btoday\b/i.test(s)) return centralToDate(today.y, today.mo, today.d, at?.h ?? 12, at?.mi ?? 0);
  if (/\byesterday\b/i.test(s)) {
    const y = centralParts(new Date(now.getTime() - 86400_000));
    return centralToDate(y.y, y.mo, y.d, at?.h ?? 12, at?.mi ?? 0);
  }
  // 28/11/2026 (Depop, day first) or 11/2/26 (Whatnot, month first)
  m = s.match(/\b(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})\b/);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    const [d, mo] = venue === "depop" ? [a, b] : [b, a];
    if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) return centralToDate(y, mo, d, at?.h ?? 12, at?.mi ?? 0);
    return null;
  }
  // "4 Oct 2026 2:12 PM" / "Nov 2, 7:26 AM" / "Nov 21"
  m = s.match(/\b(\d{1,2})\s+([A-Za-z]{3})[a-z]*\.?,?\s+(\d{4})\b/) ?? null;
  let d: number | null = null;
  let mo: number | null = null;
  let y: number | null = null;
  if (m) {
    d = Number(m[1]);
    mo = MONTHS.indexOf(m[2].toLowerCase()) + 1;
    y = Number(m[3]);
  } else {
    const m2 = s.match(/\b([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2})(?:,?\s+(\d{4}))?\b/);
    if (m2) {
      mo = MONTHS.indexOf(m2[1].toLowerCase()) + 1;
      d = Number(m2[2]);
      y = m2[3] ? Number(m2[3]) : null;
    }
  }
  if (d && mo) {
    if (y == null) {
      // No year shown: the most recent such date.
      y = today.y;
      if (centralToDate(y, mo, d, 0, 0).getTime() > now.getTime() + 86400_000) y -= 1;
    }
    return centralToDate(y, mo, d, at?.h ?? 12, at?.mi ?? 0);
  }
  if (at) return centralToDate(today.y, today.mo, today.d, at.h, at.mi);
  return null;
}

// ── Which conversations to open ──────────────────────────────────────────

/** Anything quieter than this when first seen is history, not a to-do. */
export const FIRST_SEEN_DAYS = 30;
/** How often a Poshmark case that needs a reply is re-read (Todd may have answered in the app). */
export const RECHECK_MS = 30 * 60_000;
export const MAX_OPEN = 6;

export type KnownCase = { state: string; sig: string | null; checkedAt: Date | null };

/**
 * From a venue's list, the conversations worth opening in full this round:
 * new ones, ones whose newest line changed, and (Poshmark) ones still
 * waiting on Todd — his own comment never shows in the list.
 */
export function planOpens(venue: ReadVenue, items: ExtListItem[], known: Map<string, KnownCase>, now = new Date(), max = MAX_OPEN): string[] {
  const want: { key: string; at: number; rank: number }[] = [];
  const seen = new Set<string>();
  for (const it of items) {
    if (seen.has(it.key)) continue;
    seen.add(it.key);
    const at = parseVenueTime(venue, it.timeText, null, now);
    const k = known.get(it.key);
    const sig = listSig(venue, it);
    if (!k) {
      if (at && now.getTime() - at.getTime() > FIRST_SEEN_DAYS * 86400_000) continue;
      want.push({ key: it.key, at: at?.getTime() ?? now.getTime(), rank: 0 });
    } else if (k.sig !== sig) {
      want.push({ key: it.key, at: at?.getTime() ?? now.getTime(), rank: 0 });
    } else if (venue === "poshmark" && k.state === "needs_reply" && (!k.checkedAt || now.getTime() - k.checkedAt.getTime() > RECHECK_MS)) {
      want.push({ key: it.key, at: at?.getTime() ?? 0, rank: 1 });
    }
  }
  return want.sort((a, b) => a.rank - b.rank || b.at - a.at).slice(0, max).map((w) => w.key);
}

/**
 * Times for a conversation's messages, oldest first. A message already
 * stored keeps its time; a new one takes the page's time, but never lands
 * before the message above it (Poshmark's "2 days ago" can't order two
 * comments from the same day).
 */
export function orderTimes(messages: ExtMessage[], stored: (Date | null)[], venue: string, now = new Date()): Date[] {
  const out: Date[] = [];
  let floor = 0;
  messages.forEach((m, i) => {
    let t: Date;
    const had = stored[i];
    if (had) t = had;
    else {
      const parsed = parseVenueTime(venue, m.timeText, m.dayText, now)?.getTime() ?? now.getTime();
      t = new Date(Math.min(Math.max(parsed, floor + 1000), Math.max(now.getTime(), floor + 1000)));
    }
    floor = Math.max(floor, t.getTime());
    out.push(t);
  });
  return out;
}

/** Why a reply can't be queued for a venue, or null when it can. */
export function queueProblem(venue: string, kind: string, text: string): string | null {
  const t = text.trim();
  if (!isSendVenue(venue)) return venue === "ebay" ? "eBay replies are sent straight from this page." : "There is no desk sender for this marketplace yet; use Copy and open.";
  if (kind !== "message" && kind !== "comment") return "Only buyer messages and comments can be answered from the desk queue.";
  if (!t) return "The reply is empty.";
  const max = replyLimit(venue);
  if (t.length > max) return `This is ${t.length} characters; the limit here is ${max}.`;
  // Marketplaces flag contact details as an attempt to sell off the site.
  if (/(?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}\b/.test(t)) return "The reply looks like it contains a phone number, which marketplaces flag.";
  if (/[\w.+-]+@[\w-]+\.[a-z]{2,}/i.test(t)) return "The reply contains an email address, which marketplaces flag.";
  return null;
}
