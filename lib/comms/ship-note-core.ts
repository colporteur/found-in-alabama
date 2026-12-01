// The Standard Envelope note (Phase COMMS-6d): a short message to an eBay
// buyer whose order just went by eBay Standard Envelope, saying up front that
// the tracking will look empty. Pure — see ship-note-core.test.mts.
//
// The wording is Todd's (he edits it on /admin/inbox/notes); this file only
// decides who gets one and fills in the item's name.

import { isStandardEnvelope, replyProblem } from "./ebay-core";

export const NOTE_MODES = ["off", "review", "auto"] as const;
export type NoteMode = (typeof NOTE_MODES)[number];

export type NoteSettings = {
  /** off: nothing. review: notes wait for Todd to send. auto: sent as soon as the tracking is on file. */
  mode: NoteMode;
  text: string;
  /** A package shipped longer ago than this gets no note (a late one would only confuse). */
  maxAgeDays: number;
  /** Set when the mode last left "off": nothing shipped before it gets a note. */
  since: string | null;
};

export const DEFAULT_NOTE = `Hi, and thank you for your order! Your {item} has shipped by eBay Standard Envelope. That is letter mail with limited tracking: it is only scanned at sorting centers, so the tracking often shows little or nothing until it is delivered. If it hasn't reached you in a couple of weeks, just send me a message and I'll make it right.

Todd`;

export const NOTE_MAX = 1000;

export function cleanNoteSettings(raw: unknown, prev?: NoteSettings | null, now = new Date()): NoteSettings {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const mode = (NOTE_MODES as readonly string[]).includes(String(r.mode)) ? (String(r.mode) as NoteMode) : "off";
  const text = typeof r.text === "string" && r.text.trim() ? r.text.replace(/\r\n/g, "\n").trim().slice(0, NOTE_MAX) : DEFAULT_NOTE;
  const days = Number(r.maxAgeDays);
  const maxAgeDays = Number.isFinite(days) ? Math.min(7, Math.max(1, Math.round(days))) : 3;
  const kept = typeof r.since === "string" && !Number.isNaN(new Date(r.since).getTime()) ? r.since : null;
  // Turning it on starts the clock: the backlog is never messaged.
  const since = mode === "off" ? null : prev && prev.mode !== "off" && prev.since ? prev.since : prev ? now.toISOString() : kept ?? now.toISOString();
  return { mode, text, maxAgeDays, since };
}

/** A listing title cut to something that reads well mid-sentence. */
export function shortTitle(title: string | null | undefined): string {
  const t = String(title ?? "").replace(/\s+/g, " ").trim();
  if (!t) return "order";
  if (t.length <= 60) return t;
  const cut = t.slice(0, 60);
  return `${cut.slice(0, cut.lastIndexOf(" ") > 30 ? cut.lastIndexOf(" ") : 60).replace(/[\s,;:–-]+$/, "")}…`;
}

/** The note for one package. `more` = other items in the same envelope or sent to the same buyer that day. */
export function fillNote(template: string, item: { title: string | null; more?: number }): string {
  const name = item.more && item.more > 0 ? `${shortTitle(item.title)} (and ${item.more} more)` : shortTitle(item.title);
  return template.replace(/\{item\}/gi, name).trim();
}

/** Why this wording can't be sent on eBay, or null. */
export function noteProblem(text: string): string | null {
  const t = text.trim();
  if (t.length > NOTE_MAX) return `Keep the note under ${NOTE_MAX} characters; this is ${t.length}.`;
  if (/https?:\/\/|www\./i.test(t)) return "The note contains a web link, which eBay flags.";
  return replyProblem(t);
}

export type NoteOrder = {
  orderId: string;
  buyer: string | null;
  status: string;
  shippedAt: Date | null;
  trackingNumber: string | null;
  itemId: string | null;
  title: string | null;
  lines: number;
  /** The buyer has written to Todd since this order sold. */
  buyerWrote: boolean;
};

export type NotePlan = { orderId: string; buyer: string; itemId: string; title: string | null; more: number } | { orderId: string; skip: string };

/**
 * Who gets a note. One per buyer: a second Standard Envelope to the same
 * buyer rides along ("and 1 more"). `noted` = buyers already sent or queued
 * a note recently (lower case).
 */
export function planNotes(orders: NoteOrder[], s: NoteSettings, noted: ReadonlySet<string>, now = new Date()): NotePlan[] {
  const out: NotePlan[] = [];
  const first = new Map<string, Extract<NotePlan, { buyer: string }>>();
  const since = s.since ? new Date(s.since).getTime() : now.getTime();
  for (const o of orders) {
    if (!isStandardEnvelope(o.trackingNumber) || o.status !== "shipped" || !o.shippedAt) continue;
    const age = now.getTime() - o.shippedAt.getTime();
    if (o.shippedAt.getTime() < since || age > s.maxAgeDays * 86400_000) continue;
    const buyer = (o.buyer ?? "").trim();
    if (!buyer) out.push({ orderId: o.orderId, skip: "No buyer username on the order." });
    else if (!o.itemId) out.push({ orderId: o.orderId, skip: "No eBay item number on the order." });
    else if (o.buyerWrote) out.push({ orderId: o.orderId, skip: "The buyer has already written about this order; answer them there." });
    else if (noted.has(buyer.toLowerCase())) out.push({ orderId: o.orderId, skip: "This buyer was sent the note for another envelope." });
    else if (first.has(buyer.toLowerCase())) {
      first.get(buyer.toLowerCase())!.more += o.lines;
      out.push({ orderId: o.orderId, skip: "Covered by the note for this buyer's other envelope." });
    } else {
      const p = { orderId: o.orderId, buyer, itemId: o.itemId, title: o.title, more: Math.max(0, o.lines - 1) };
      first.set(buyer.toLowerCase(), p);
      out.push(p);
    }
  }
  return out;
}
