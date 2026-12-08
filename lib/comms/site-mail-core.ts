// Mail written to the shops' own addresses (Phase COMMS-6e): which stored
// emails are a person writing to Todd, and how one becomes an inbox case.
// Pure — see site-mail-core.test.mts.
//
// Marketplace notification mail has its own reader (email-core / classify);
// this file is for everything else that reaches an address on
// foundinalabama.com or theephemeralstate.com that the site keeps a copy of.

export type SiteVenue = "fia" | "tes" | "rnr";

/** Which shop an address belongs to. */
export function siteVenue(toAddress: string | null | undefined): SiteVenue {
  const to = String(toAddress ?? "").trim();
  if (/@theephemeralstate\.com$/i.test(to)) return "tes";
  if (/@revelryandreverence\.com$/i.test(to)) return "rnr";
  return "fia";
}

/** Senders the notification reader or the sale reader already deals with. */
export const HANDLED_ELSEWHERE = ["%mercari.com", "%poshmark.com", "%depop.com", "%hippostcard.com", "%whatnot.com", "%ebay.com", "%nifty.ai", "%etsy.com"];

/** The header block of a stored raw message (base64), unfolded, lower-cased names. */
export function headersOf(rawBase64: string | null | undefined): Record<string, string> {
  if (!rawBase64) return {};
  let head = "";
  try {
    // Headers are at the front; 24 KB of base64 is 18 KB of message.
    head = Buffer.from(rawBase64.slice(0, 24000), "base64").toString("latin1");
  } catch {
    return {};
  }
  const end = head.search(/\r?\n\r?\n/);
  if (end >= 0) head = head.slice(0, end);
  const out: Record<string, string> = {};
  for (const line of head.replace(/\r?\n[ \t]+/g, " ").split(/\r?\n/)) {
    const m = line.match(/^([A-Za-z0-9-]+):\s*(.*)$/);
    if (m && !(m[1].toLowerCase() in out)) out[m[1].toLowerCase()] = m[2].trim();
  }
  return out;
}

const ROBOT_LOCAL = /^(?:no[-_.]?reply|do[-_.]?not[-_.]?reply|donotreply|mailer-daemon|postmaster|bounces?|notifications?|notify|alerts?|news(?:letter)?|updates?|marketing|promo(?:tions)?|digest|billing|invoice|receipts?|auto(?:mated)?|system|security)(?:[+._-].*)?$/i;
const ROBOT_DOMAIN = /(?:^|\.)(?:stripe\.com|resend\.com|resend\.dev|vercel\.com|cloudflare\.com|google\.com|accounts\.google\.com|github\.com|paypal\.com|intuit\.com|pirateship\.com|usps\.com|usps\.gov|facebookmail\.com|linkedin\.com|amazon\.com|neon\.tech|shopify\.com|mailchimp\.com|substack\.com)$/i;

export type SenderKind = "person" | "automated" | "own";

/**
 * Is this a person writing in? `own` = Todd's own addresses (his replies and
 * tests). When in doubt it is a person: a real customer filed as noise is the
 * worse mistake, and a stray notice is one press to resolve.
 */
export function senderKind(m: { from: string | null; headers: Record<string, string>; own: ReadonlySet<string> }): SenderKind {
  const from = String(m.from ?? "").trim().toLowerCase();
  if (!from || !from.includes("@")) return "automated";
  const [local, domain] = [from.slice(0, from.lastIndexOf("@")), from.slice(from.lastIndexOf("@") + 1)];
  if (m.own.has(from) || /^(?:foundinalabama|theephemeralstate|revelryandreverence)\.com$/.test(domain)) return "own";
  const h = m.headers;
  if (h["list-unsubscribe"] || h["list-id"] || h["feedback-id"] || h["x-auto-response-suppress"]) return "automated";
  if (/^auto-/i.test(h["auto-submitted"] ?? "") || /^(?:bulk|list|junk)$/i.test(h["precedence"] ?? "")) return "automated";
  if (ROBOT_LOCAL.test(local) || ROBOT_DOMAIN.test(domain)) return "automated";
  return "person";
}

/** One conversation per correspondent per shop address. */
export const mailThreadKey = (to: string, from: string) => `mail|${to.trim().toLowerCase()}|${from.trim().toLowerCase()}`;

const QUOTE_START = [/^On .{6,120} wrote:\s*$/i, /^-{2,} ?Original Message ?-{2,}/i, /^From: .+/i, /^_{10,}\s*$/, /^Sent from my /i];

/** What they wrote, without the quoted thread underneath or a phone's sign-off. */
export function mailBody(text: string | null | undefined): string {
  const lines = String(text ?? "").replace(/\r\n/g, "\n").replace(/ /g, " ").split("\n");
  let cut = lines.length;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i].trim();
    // "From:" only starts a quote after some text of their own.
    if (QUOTE_START.some((rx, n) => rx.test(l) && (n !== 2 || i > 0))) {
      cut = i;
      break;
    }
    // A run of ">" lines to the end is the quoted message.
    if (l.startsWith(">") && lines.slice(i).every((x) => !x.trim() || x.trim().startsWith(">"))) {
      cut = i;
      break;
    }
  }
  const kept = lines.slice(0, cut).join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return (kept || lines.join("\n").trim()).slice(0, 8000);
}

/** Opens Todd's mail app on a reply to them. */
export function replyLink(from: string, subject: string | null | undefined): string {
  const s = String(subject ?? "").trim();
  const re = s ? (/^re:/i.test(s) ? s : `Re: ${s}`) : "";
  return `mailto:${encodeURIComponent(from.trim()).replace(/%40/g, "@")}${re ? `?subject=${encodeURIComponent(re.slice(0, 150))}` : ""}`;
}
