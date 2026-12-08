// Pure helpers that turn a classified notification email into an inbox case
// (Phase COMMS-2). No I/O — see email-core.test.mts.

import { tidy, type Classified, type CommsVenue } from "./classify";

const VENUE_NAME: Record<CommsVenue, string> = { ebay: "eBay", mercari: "Mercari", poshmark: "Poshmark", depop: "Depop", whatnot: "Whatnot", hip: "HipPostcard" };
/** Mail written to the shops' own addresses (COMMS-6e). */
const SITE_NAME: Record<string, string> = { fia: "Found in Alabama mail", tes: "Ephemeral State mail", rnr: "Revelry & Reverence mail" };
export const venueName = (v: string): string => VENUE_NAME[v as CommsVenue] ?? SITE_NAME[v] ?? v;

const norm = (s: string | null | undefined) => tidy(s).toLowerCase().replace(/\.\.\.$|…$/, "").trim();

/**
 * Which case an email belongs to. Emails about the same buyer + item share
 * a key so follow-ups land on one case; anything we can't tie down gets a
 * case of its own.
 */
export function threadKey(c: Classified, emailId: string): string {
  const user = norm(c.username);
  const title = norm(c.title);
  switch (c.kind) {
    case "message":
      if (c.refType === "order" && c.refId) return `order|${c.refId}`;
      if (title || user) return `chat|${title}|${user}`;
      break;
    case "comment":
      if (title || user) return `comment|${title}|${user}`;
      break;
    case "offer":
    case "offer_reminder":
    case "offer_ended":
      // Depop names only the buyer, Mercari only the item — key on what is there.
      if (c.venue === "mercari" || c.venue === "hip") return `offer||${title}`;
      if (user || title) return `offer|${user}|${c.venue === "depop" ? "" : title}`;
      break;
  }
  return `mail|${emailId}`;
}

const CTA = /^(?:respond(?: now)?|view (?:message|offer|comment)|see (?:offer|message)|reply|accept or counter|review offer|view)$/i;

/** The link behind the email's main button, so the case can open the right screen. */
export function openUrlFrom(venue: string, html: string | null | undefined): string | null {
  if (!html) return null;
  const anchors = [...html.matchAll(/<a\b[^>]*?href\s*=\s*"([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)];
  for (const [, hrefRaw, inner] of anchors) {
    const label = inner.replace(/<!--[\s\S]*?-->/g, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
    if (!CTA.test(label)) continue;
    const href = hrefRaw.replace(/&amp;/g, "&");
    if (!/^https:\/\//i.test(href)) continue;
    if (venue === "poshmark") {
      // Poshmark wraps the real page in a tracking redirect; unwrap it.
      try {
        const u = new URL(href);
        const rd = u.searchParams.get("rd_url");
        if (/(^|\.)poshmark\.com$/.test(u.hostname) && rd && rd.startsWith("/")) return `https://poshmark.com${rd.split("?")[0]}`;
      } catch {
        // fall through to the raw link
      }
    }
    return href;
  }
  return null;
}

/** Mercari puts the buyer's chat text in a <q> element. */
export function mercariChatText(html: string | null | undefined, text: string | null | undefined): string | null {
  const m = (html ?? "").match(/<q\b[^>]*>([\s\S]*?)<\/q>/i) ?? (text ?? "").match(/<q>([\s\S]*?)<\/q>/i);
  if (!m) return null;
  const t = m[1].replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, " ").trim();
  return t || null;
}

const dollars = (n: number) => `$${n.toFixed(2).replace(/\.00$/, "")}`;

/** What to show as the message on the case. */
export function bodyFor(c: Classified, o: { subject: string | null; text: string | null; html: string | null }): string {
  const v = venueName(c.venue);
  if (c.kind === "message" && c.venue === "mercari") return mercariChatText(o.html, o.text) ?? `(Open it on ${v} to read the message.)`;
  if (c.kind === "message" || c.kind === "comment") return `(${v}'s email doesn't include the ${c.kind === "comment" ? "comment" : "message"} text. Open it on ${v} to read and answer.)`;
  if (c.kind === "offer") {
    const listed = tidy(o.text).match(/Listing Price \$([\d,.]+)/i)?.[1];
    const parts = [c.amount != null ? `Offer of ${dollars(c.amount)}` : "New offer"];
    if (listed) parts.push(`listed at $${listed}`);
    if (c.title) parts.push(`on ${c.title}`);
    return `${parts.join(", ")}.`;
  }
  const snippet = tidy(o.text).slice(0, 600);
  return [tidy(o.subject), snippet].filter(Boolean).join("\n\n");
}

/** When an offer lapses. Depop and Poshmark give buyers' offers 24 hours. */
export function dueAtFor(c: Classified, at: Date): Date | null {
  if (c.kind !== "offer" && c.kind !== "offer_reminder") return null;
  return new Date(at.getTime() + (c.expiresInHours ?? 24) * 3600_000);
}

/** The case kind an email opens. */
export function caseKindFor(c: Classified): string {
  if (c.kind === "message" || c.kind === "comment" || c.kind === "offer" || c.kind === "warning") return c.kind;
  return "other";
}
