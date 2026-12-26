// People offering to sell to Todd through the "We buy" forms (WE-BUY-1):
// what a submission must contain, the on/off switch, and the wording of the
// inbox entry and the two emails. Pure, and safe to import in the browser
// (the form uses its limits and labels) — see core.test.mts.
//
// Nothing here makes an offer or agrees a price. A submission is a seller's
// asking price (or a request for an offer); Todd answers every one himself.

// "rnr" is Revelry & Reverence. Its form asks the same questions as Found
// in Alabama's (how the things would reach Todd), not The Ephemeral State's
// weight and postage questions.
export type BuySite = "fia" | "tes" | "rnr";
export const BUY_SITES: readonly BuySite[] = ["fia", "tes", "rnr"];
export const isBuySite = (v: unknown): v is BuySite => v === "fia" || v === "tes" || v === "rnr";

/** The address sellers' replies come back to; set to "Site inbox + forward" in Admin → Mail. */
export const BUY_ADDRESS: Record<BuySite, string> = {
  fia: "buying@foundinalabama.com",
  tes: "buying@theephemeralstate.com",
  rnr: "buying@revelryandreverence.com",
};
export const BUY_BRAND: Record<BuySite, { name: string; site: string }> = {
  fia: { name: "Found in Alabama", site: "https://www.foundinalabama.com" },
  tes: { name: "The Ephemeral State", site: "https://theephemeralstate.com" },
  rnr: { name: "Revelry & Reverence", site: "https://revelryandreverence.com" },
};

export const PAY_PREFS = ["paypal", "venmo", "check"] as const;
export type PayPref = (typeof PAY_PREFS)[number];
export const PAY_LABEL: Record<PayPref, string> = { paypal: "PayPal", venmo: "Venmo", check: "Check" };

/** The optional "How did you find us?" question. */
export const FOUND_VIA = ["ai", "search", "marketplace", "package", "word", "other"] as const;
export type FoundVia = (typeof FOUND_VIA)[number];
export const FOUND_VIA_LABEL: Record<FoundVia, string> = {
  ai: "An AI assistant (ChatGPT, Claude, Gemini or similar)",
  search: "A web search",
  marketplace: "eBay or another marketplace",
  package: "A note in a package I bought",
  word: "Someone told me",
  other: "Somewhere else",
};

/** How the things would reach Todd (Found in Alabama form only). */
export const HANDOVERS = ["pickup", "meet", "ship"] as const;
export type Handover = (typeof HANDOVERS)[number];
export const HANDOVER_LABEL: Record<Handover, string> = {
  pickup: "Pickup within about an hour of Lineville",
  meet: "Meet in Huntsville, Birmingham or Tuscaloosa",
  ship: "Ship it",
};

/** How a seller would mail a lot to Todd (The Ephemeral State form's shipping estimate, WE-BUY-3). */
export const SHIP_SERVICES = ["ground", "media"] as const;
export type BuyShipService = (typeof SHIP_SERVICES)[number];
export const SHIP_SERVICE_LABEL: Record<BuyShipService, string> = { ground: "USPS Ground Advantage", media: "USPS Media Mail" };
/** The Postal Service's own page on what Media Mail may contain. */
export const MEDIA_MAIL_RULES_URL = "https://faq.usps.com/s/article/What-is-Media-Mail-Book-Rate";
export type ShipRateRow = { maxOz: number; price: number };
export type ShipRates = Record<BuyShipService, ShipRateRow[]>;

/**
 * Roughly what a package of this weight costs to mail, from Todd's own rate
 * tables (the ones the shop charges buyers by, /admin/fia-shop). An
 * estimate: Ground Advantage really varies with distance and box size, and
 * the tables are one mid-distance price per weight. null when there is no
 * usable weight or the package is heavier than the tables go.
 */
export function shipEstimate(weightLb: string | number | null | undefined, service: BuyShipService | null | undefined, rates: ShipRates | null | undefined): string | null {
  const lb = Number(weightLb);
  if (!service || !rates || !Number.isFinite(lb) || lb <= 0) return null;
  const table = [...(rates[service] ?? [])].filter((r) => Number.isFinite(r.maxOz) && Number.isFinite(r.price) && r.maxOz > 0 && r.price >= 0).sort((a, b) => a.maxOz - b.maxOz);
  // Media Mail is charged by the whole pound; any fraction counts as the next one.
  const oz = (service === "media" ? Math.ceil(lb - 1e-9) : lb) * 16;
  const i = table.findIndex((r) => r.maxOz >= oz - 1e-9);
  if (i < 0) return null;
  const row = table[i];
  const prev = i > 0 ? table[i - 1] : null;
  // Media Mail rises evenly by the pound, so where the table skips pounds
  // (10 lb, then 15, 20, 30) the pounds in between are worked out pro rata
  // rather than charged at the next row up.
  if (service === "media" && prev && row.maxOz - prev.maxOz > 16) {
    return (prev.price + ((row.price - prev.price) * (oz - prev.maxOz)) / (row.maxOz - prev.maxOz)).toFixed(2);
  }
  return row.price.toFixed(2);
}

export const MAX_PHOTOS = 12;
export const MAX_DESCRIPTION = 4000;
/** One photo, after the browser has shrunk it. Vercel refuses bodies over 4.5 MB. */
export const MAX_PHOTO_BYTES = 4_400_000;

// ---------- the switch ----------

export type BuySettings = Record<BuySite, { on: boolean }>;
export const DEFAULT_BUY_SETTINGS: BuySettings = { fia: { on: true }, tes: { on: true }, rnr: { on: true } };

export function cleanBuySettings(raw: unknown, prev: BuySettings = DEFAULT_BUY_SETTINGS): BuySettings {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const one = (site: BuySite) => {
    const v = r[site] && typeof r[site] === "object" ? (r[site] as Record<string, unknown>).on : undefined;
    return { on: typeof v === "boolean" ? v : prev[site].on };
  };
  return { fia: one("fia"), tes: one("tes"), rnr: one("rnr") };
}

// ---------- a submission ----------

export type BuySubmission = {
  site: BuySite;
  name: string;
  email: string;
  city: string | null;
  state: string | null;
  zip: string | null;
  description: string;
  /** Dollars, two decimals, as text; null when they asked for an offer. */
  askingPrice: string | null;
  wantsOffer: boolean;
  /** TES: does their price include shipping to Todd? null = not asked / not answered. */
  shippingIncluded: boolean | null;
  estWeightLb: string | null;
  /** TES: the mail service they picked for the shipping estimate, when they gave a weight. */
  shipService: BuyShipService | null;
  /** Dollars, set by the server from the rate tables; null when it couldn't be worked out. */
  shipEstimate: string | null;
  /** FIA only. */
  handover: Handover | null;
  payPref: PayPref | null;
};

export type CleanResult = { ok: true; value: BuySubmission } | { ok: false; field: string; error: string };

const text = (v: unknown, max: number) => String(v ?? "").replace(/\r\n/g, "\n").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim().slice(0, max);
const line = (v: unknown, max: number) => text(v, max).replace(/\s+/g, " ");
const EMAIL = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[a-z]{2,}$/i;

/** "$1,250", "1250.5", "1250" → "1250.00"; anything else → null. */
export function parseMoney(v: unknown): string | null {
  const s = String(v ?? "").replace(/[$,\s]/g, "");
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(s)) return null;
  const n = Number(s);
  return n > 0 ? n.toFixed(2) : null;
}

export function cleanSubmission(raw: unknown): CleanResult {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const bad = (field: string, error: string): CleanResult => ({ ok: false, field, error });
  if (!isBuySite(r.site)) return bad("site", "Something went wrong with the form. Please reload the page and try again.");
  const site = r.site;
  const name = line(r.name, 120);
  if (name.length < 2) return bad("name", "Please tell me your name.");
  const email = line(r.email, 200).toLowerCase();
  if (!EMAIL.test(email)) return bad("email", "Please enter an email address I can reply to.");
  const description = text(r.description, MAX_DESCRIPTION);
  if (description.length < 20) return bad("description", "Please describe what you have in a sentence or two: what it is, roughly how much, and its condition.");
  const wantsOffer = r.wantsOffer === true;
  const askingRaw = String(r.askingPrice ?? "").trim();
  const askingPrice = askingRaw ? parseMoney(askingRaw) : null;
  if (askingRaw && !askingPrice) return bad("askingPrice", "Please enter your asking price as a dollar amount, like 150.");
  if (!askingPrice && !wantsOffer) return bad("askingPrice", "Please enter an asking price, or tick “Make me an offer”.");
  if (r.owns !== true) return bad("owns", "Please confirm these items are yours to sell.");
  const zip = line(r.zip, 10);
  if (zip && !/^\d{5}(-\d{4})?$/.test(zip)) return bad("zip", "Please enter a 5-digit ZIP code.");
  const state = line(r.state, 40) || null;
  const city = line(r.city, 80) || null;
  const payPref = (PAY_PREFS as readonly string[]).includes(String(r.payPref)) ? (r.payPref as PayPref) : null;

  let shippingIncluded: boolean | null = null;
  let estWeightLb: string | null = null;
  let handover: Handover | null = null;
  let shipService: BuyShipService | null = null;
  if (site === "tes") {
    shippingIncluded = askingPrice ? r.shippingIncluded === true : null;
    const w = String(r.estWeightLb ?? "").trim();
    if (w) {
      if (!/^\d{1,4}(\.\d)?$/.test(w) || Number(w) <= 0) return bad("estWeightLb", "Please enter the weight in pounds, like 12.");
      estWeightLb = Number(w).toFixed(1);
      shipService = (SHIP_SERVICES as readonly string[]).includes(String(r.shipService)) ? (r.shipService as BuyShipService) : null;
    }
  } else {
    handover = (HANDOVERS as readonly string[]).includes(String(r.handover)) ? (r.handover as Handover) : null;
    if (!handover) return bad("handover", "Please choose how you'd like to hand things over.");
    if (!city && !zip) return bad("city", "Please tell me your town or ZIP code so I know how far away you are.");
  }
  return { ok: true, value: { site, name, email, city, state, zip: zip || null, description, askingPrice, wantsOffer: !askingPrice || wantsOffer, shippingIncluded, estWeightLb, shipService, shipEstimate: null, handover, payPref } };
}

/**
 * Notes the site adds under the seller's own words, kept in the description
 * so they show everywhere it does (inbox, alert, connector) with no new column.
 */
const POSSIBLE_SPAM = "[Site note: possible spam. The hidden box was filled in, or the form was sent within seconds. An AI assistant filling in the form for a seller can look the same.]";
export function withSiteNotes(description: string, notes: { foundVia?: unknown; suspicious?: boolean }): string {
  const out = [description];
  const via = String(notes.foundVia ?? "");
  if ((FOUND_VIA as readonly string[]).includes(via)) out.push(`[Found us through: ${FOUND_VIA_LABEL[via as FoundVia]}]`);
  if (notes.suspicious) out.push(POSSIBLE_SPAM);
  return out.length > 1 ? `${out[0]}\n\n${out.slice(1).join("\n")}` : description;
}
export const isPossibleSpam = (s: { description: string }): boolean => s.description.endsWith(POSSIBLE_SPAM);

/**
 * Bots fill hidden fields and submit at once; people do neither. An AI
 * assistant acting for a real seller might, so these are labelled and kept
 * (see withSiteNotes), never thrown away.
 */
export function looksAutomated(raw: unknown): boolean {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  if (String(r.website ?? "").trim()) return true;
  const ms = Number(r.elapsedMs);
  return Number.isFinite(ms) && ms >= 0 && ms < 2500;
}

// ---------- wording ----------

export const buyThreadKey = (id: string) => `buy|${id}`;

export function whereText(s: Pick<BuySubmission, "city" | "state" | "zip">): string | null {
  const place = [s.city, s.state].filter(Boolean).join(", ");
  return [place, s.zip].filter(Boolean).join(" ") || null;
}

export function askingText(s: Pick<BuySubmission, "askingPrice" | "wantsOffer" | "shippingIncluded">): string {
  if (!s.askingPrice) return "Wants an offer";
  const ship = s.shippingIncluded == null ? "" : s.shippingIncluded ? ", shipping included" : ", shipping not included";
  return `Asking $${s.askingPrice}${ship}`;
}

export function caseTitle(s: Pick<BuySubmission, "description" | "askingPrice" | "wantsOffer" | "shippingIncluded">): string {
  const first = s.description.split("\n")[0].replace(/\s+/g, " ").trim();
  const what = first.length > 70 ? `${first.slice(0, 67).trimEnd()}…` : first;
  return `${isPossibleSpam(s) ? "Possible spam · " : ""}${s.askingPrice ? `$${s.askingPrice}` : "Offer wanted"} · ${what}`;
}

/** The first entry in the inbox thread: everything they sent, as plain text. */
export function summaryText(s: BuySubmission, photoCount: number): string {
  const rows: string[] = [s.description, ""];
  rows.push(askingText(s));
  if (s.estWeightLb) rows.push(`Estimated weight: ${Number(s.estWeightLb)} lb`);
  if (s.shipService) rows.push(`Shipping estimate: ${s.shipEstimate ? `about $${s.shipEstimate}` : "couldn't be worked out"} by ${SHIP_SERVICE_LABEL[s.shipService]}`);
  if (s.handover) rows.push(`Handover: ${HANDOVER_LABEL[s.handover]}`);
  const where = whereText(s);
  if (where) rows.push(`Location: ${where}`);
  if (s.payPref) rows.push(`Would like to be paid by: ${PAY_LABEL[s.payPref]}`);
  rows.push(`Photos: ${photoCount}`);
  rows.push("Confirmed the items are theirs to sell.");
  rows.push("", `${s.name} <${s.email}>`);
  return rows.join("\n");
}

const esc = (v: unknown) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export type Mail = { subject: string; text: string; html: string };

/** To Todd: someone has something to sell. */
export function alertMail(s: BuySubmission, photos: string[], caseUrl: string): Mail {
  const brand = BUY_BRAND[s.site].name;
  const subject = `Selling to you (${s.site.toUpperCase()}): ${caseTitle(s)}`.slice(0, 160);
  const body = summaryText(s, photos.length);
  const thumbs = photos
    .slice(0, 6)
    .filter((u) => /^https:\/\//.test(u))
    .map((u) => `<a href="${esc(u)}"><img src="${esc(u)}" alt="" width="150" style="width:150px;height:auto;margin:0 6px 6px 0;border:1px solid #ddd;border-radius:4px"></a>`)
    .join("");
  return {
    subject,
    text: `${brand} — someone has something to sell.\n\n${body}\n\nOpen it in the inbox: ${caseUrl}`,
    html: `<div style="font-family:system-ui,sans-serif;font-size:15px;color:#1c1a17"><p><strong>${esc(brand)}</strong> — someone has something to sell.</p><p style="white-space:pre-wrap">${esc(body)}</p>${thumbs ? `<p>${thumbs}</p>` : ""}<p><a href="${esc(caseUrl)}">Open it in the inbox</a></p></div>`,
  };
}

/** To the seller: it arrived, and what happens next. Promises no price and no purchase. */
export function confirmMail(s: BuySubmission, photoCount: number): Mail {
  const brand = BUY_BRAND[s.site].name;
  const first = s.name.split(/\s+/)[0] || "there";
  const lines = [
    `Hi ${first},`,
    "",
    `Thanks for sending this to ${brand}. I have your description${photoCount ? ` and ${photoCount} photo${photoCount === 1 ? "" : "s"}` : ""}, and I'll look it over and write back from this address, usually within two days.`,
    "",
    "A few things to know:",
    "- Please don't ship anything until we've agreed on a price.",
    "- If I can use it, I'll reply with an offer or a question. If it isn't a fit, I'll tell you that too.",
    "- You can reply to this email to add details or more photos.",
    "",
    `What you sent: ${askingText(s)}.`,
    "",
    "Todd",
    brand,
  ];
  const textBody = lines.join("\n");
  return {
    subject: `I got your photos — ${brand}`,
    text: textBody,
    html: `<div style="font-family:system-ui,sans-serif;font-size:15px;color:#1c1a17;white-space:pre-wrap">${esc(textBody)}</div>`,
  };
}

/** A reply to a seller must say something and stay a sensible length. */
export function replyProblem(textBody: string): string | null {
  const t = textBody.trim();
  if (t.length < 2) return "Write a reply first.";
  if (t.length > 6000) return "That reply is too long for one email (6,000 characters at most).";
  return null;
}
