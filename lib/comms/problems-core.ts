// Problem-rate reporting (Phase COMMS-6c): which packages had something go
// wrong, read from what the inbox already holds. Pure — see
// problems-core.test.mts.
//
// Two readers:
//   readNotice    eBay's own notices (item-not-received request, return,
//                 case, refund, cancellation). These are certain.
//   readMessages  a buyer's own words after their order ("never arrived",
//                 "came broken"). These are a guess from wording, shown as
//                 "from a message" so Todd can correct or dismiss them.
// Then buildReport counts problems against the packages that were shipped.

export const PROBLEM_KINDS = ["not_received", "damaged", "not_as_described", "return", "cancel", "refund", "other"] as const;
export type ProblemKind = (typeof PROBLEM_KINDS)[number];

export const KIND_LABEL: Record<ProblemKind, string> = {
  not_received: "Never arrived",
  damaged: "Arrived damaged",
  not_as_described: "Wrong or not as described",
  return: "Return (no reason on file)",
  cancel: "Cancel request",
  refund: "Refund only",
  other: "Other",
};

export const isProblemKind = (v: unknown): v is ProblemKind => (PROBLEM_KINDS as readonly string[]).includes(String(v));

/** Which of two readings says more about what went wrong. */
const WEIGHT: Record<ProblemKind, number> = { damaged: 6, not_as_described: 5, not_received: 4, return: 3, cancel: 2, refund: 1, other: 0 };
export function mergeKind(existing: ProblemKind, incoming: ProblemKind | null): ProblemKind {
  return incoming && WEIGHT[incoming] > WEIGHT[existing] ? incoming : existing;
}

const tidy = (s: string | null | undefined) => String(s ?? "").replace(/[‘’]/g, "'").replace(/\s+/g, " ").trim();
const amount = (s: string | undefined) => {
  const n = s ? Number(s.replace(/,/g, "")) : NaN;
  return Number.isFinite(n) && n >= 0 && n < 100000 ? Math.round(n * 100) / 100 : null;
};

export type NoticeEvent = {
  /** Ties notices about the same request together. Null: the caller keys it by order or item. */
  key: string | null;
  /** Null when the notice doesn't say what kind of trouble it is (a bare "Case #"). */
  kind: ProblemKind | null;
  orderRef: string | null;
  escalated: boolean;
  refunded: number | null;
  closed: boolean;
};

const ORDER = /\b(\d{2}-\d{5}-\d{5})\b/;

/** One eBay notice (its title and text) as a problem event, or null when it isn't one. */
export function readNotice(title: string | null, body: string | null): NoticeEvent | null {
  const t = tidy(title);
  const b = tidy(body);
  const orderRef = t.match(ORDER)?.[1] ?? b.match(new RegExp(`Order number:? ?${ORDER.source}`, "i"))?.[1] ?? null;
  const refunded = amount(b.match(/Total refunded:? ?-? ?\$ ?([\d,]+\.\d{2})/i)?.[1]);
  const ev = (key: string | null, kind: ProblemKind | null, more: Partial<NoticeEvent> = {}): NoticeEvent => ({ key, kind, orderRef, escalated: false, refunded: null, closed: false, ...more });
  let m: RegExpMatchArray | null;
  if ((m = t.match(/item not received request(?: by [^:]+)?: Request (\d+)/i))) return ev(`req:${m[1]}`, "not_received");
  if ((m = t.match(/new return request (\d+)/i))) return ev(`req:${m[1]}`, "return");
  if ((m = t.match(/^Return (\d+): ?(.*)$/i))) return ev(`req:${m[1]}`, "return", { refunded: /refund issued/i.test(m[2]) ? refunded : null });
  if ((m = t.match(/: Return (\d+)$/i))) return ev(`req:${m[1]}`, "return", { closed: /return is complete/i.test(t) });
  if ((m = t.match(/^Case # ?(\d+)/i))) return ev(`req:${m[1]}`, null, { escalated: true, closed: /closed|final decision/i.test(t) });
  if ((m = t.match(/^Request (\d+) was closed/i))) return ev(`req:${m[1]}`, null, { closed: true });
  if ((m = t.match(/sent you a message: Request (\d+)/i))) return ev(`req:${m[1]}`, null);
  if (/^Order [\d-]+ has been refunded/i.test(t)) return ev(orderRef ? `refund:${orderRef}` : null, "refund", { refunded });
  if (/buyer wants to cancel an order/i.test(t)) return ev(orderRef ? `cancel:${orderRef}` : null, "cancel");
  if (/successfully canceled an order|^This order was canceled/i.test(t)) return ev(orderRef ? `cancel:${orderRef}` : null, "cancel", { closed: true });
  return null;
}

export type BuyerLine = { at: Date | null; text: string | null };

const BROKEN = "damaged|broken|bent|torn|crushed|cracked|creased|smashed|ripped|shattered|soaked|wet|water damaged|in pieces";
const RX: [ProblemKind, RegExp][] = [
  ["damaged", new RegExp(`\\b(?:arrived|came|showed up|got here|received (?:it|this|them)|it was|it is|it's|was|were) (?:\\w+ ){0,2}(?:${BROKEN})\\b|\\b(?:damaged|broken|crushed|smashed|bent) (?:in|during) (?:shipping|transit|the mail)\\b`, "i")],
  ["not_as_described", /\bnot as described\b|\b(?:the |a )?wrong (?:item|one|size|card|book|pattern|thing)\b|\b(?:not|isn't|wasn't) what i (?:ordered|bought|purchased)\b|\bsent (?:me )?the wrong\b|\b(?:is|was|were|are) missing\b|\bmissing (?:a |the |some |\d+ )?(?:piece|page|part|card|item)s?\b/i],
  ["not_received", /\b(?:haven't|have not|hasn't|has not|never|still not|still haven't|still hasn't|didn't|did not) (?:yet |ever |even )?(?:received?|arrived?|gotten|got|come|shown up|showed up|been delivered)\b|\bnot (?:been |yet )?(?:received|delivered|arrived)\b|\blost in the mail\b|\bsays (?:it was |it's |it is )?delivered but\b|\bnever (?:came|showed)\b/i],
  ["return", /\b(?:want|like|need|wish|can i|could i|may i|how do i|how can i)\b.{0,30}\breturn\b|\breturn (?:it|this|them|these|the item|the order|label|policy)\b|\bsend (?:it|this|them) back\b|\brefund\b|\bmoney back\b/i],
  ["cancel", /\bcancel/i],
];
const DAY = 86400_000;
/** A buyer asking where a package is in its first days isn't a lost package yet. */
export const NOT_RECEIVED_MIN_DAYS = 5;

/**
 * What a buyer's messages say went wrong, and when they first said it.
 * Pass only what they wrote; with `soldAt`, only messages after the sale
 * count, and "never arrived" needs the sale to be five days old.
 */
export function readMessages(lines: BuyerLine[], soldAt: Date | null = null): { kind: ProblemKind; at: Date | null } | null {
  let best: { kind: ProblemKind; at: Date | null } | null = null;
  for (const l of lines) {
    const text = tidy(l.text).replace(/[’`]/g, "'");
    if (!text) continue;
    if (soldAt && l.at && l.at.getTime() < soldAt.getTime()) continue;
    for (const [kind, rx] of RX) {
      if (!rx.test(text)) continue;
      if (kind === "not_received" && soldAt && l.at && l.at.getTime() - soldAt.getTime() < NOT_RECEIVED_MIN_DAYS * DAY) continue;
      if (!best || WEIGHT[kind] > WEIGHT[best.kind]) best = { kind, at: l.at };
      break;
    }
  }
  return best;
}

// ── shipping method ──

export type ShipMethod = "ese" | "pirate_ship" | "tracked" | "unknown";
export const METHOD_LABEL: Record<ShipMethod, string> = {
  ese: "eBay Standard Envelope",
  pirate_ship: "Pirate Ship label",
  tracked: "Other tracked label",
  unknown: "No tracking on file",
};
export function shipMethod(p: { trackingNumber: string | null; labelVia: string | null }): ShipMethod {
  if (/^ESUS/i.test(String(p.trackingNumber ?? "").trim())) return "ese";
  if (p.labelVia === "pirate_ship") return "pirate_ship";
  return p.trackingNumber ? "tracked" : "unknown";
}

// ── the report ──

export type Pkg = { id: string; venue: string; shippedAt: Date; trackingNumber: string | null; labelVia: string | null };
export type Prob = { id: string; venue: string; kind: ProblemKind; orderId: string | null; openedAt: Date; escalated: boolean; refunded: number | null; source: string };

export type Tally = { key: string; label: string; shipped: number; problems: number; notReceived: number; damaged: number };
export type Report = {
  shipped: number;
  /** Packages shipped in the period that have had a problem (cancel requests aside). */
  withProblem: number;
  byKind: { kind: ProblemKind; label: string; n: number; escalated: number; refunded: number }[];
  byVenue: Tally[];
  byMethod: Tally[];
  byMonth: Tally[];
  /** In the period, but not tied to a package in the ship queue. */
  unmatched: number;
  cancels: number;
  refunded: number;
  escalated: number;
  /** Ids of the problems counted against a package, for the list under the tables. */
  counted: string[];
};

const VENUE: Record<string, string> = { ebay: "eBay", depop: "Depop", mercari: "Mercari", poshmark: "Poshmark", whatnot: "Whatnot", hip: "HipPostcard", tes: "The Ephemeral State", fia: "Found in Alabama" };
export const venueLabel = (v: string) => VENUE[v] ?? v;
const monthOf = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago", year: "numeric", month: "2-digit" }).format(d).slice(0, 7);
const monthLabel = (m: string) => new Date(`${m}-15T12:00:00Z`).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });

/** "3 of 120 (2.5%)"; a rate from fewer than 20 packages is left as the bare count. */
export function rateText(n: number, of: number): string {
  if (!of) return n ? String(n) : "—";
  return of < 20 ? `${n} of ${of}` : `${n} of ${of} (${((n / of) * 100).toFixed(1)}%)`;
}

/**
 * Problems counted against the packages shipped since `since`. A package with
 * two problem rows counts once, under the more telling kind. Cancel requests
 * come before shipping, so they are counted on their own.
 */
export function buildReport(pkgs: Pkg[], probs: Prob[], since: Date): Report {
  const inPeriod = pkgs.filter((p) => p.shippedAt.getTime() >= since.getTime());
  const byId = new Map(inPeriod.map((p) => [p.id, p]));
  const perPkg = new Map<string, Prob>();
  let unmatched = 0;
  let cancels = 0;
  for (const pr of probs) {
    if (pr.kind === "cancel") {
      if (pr.openedAt.getTime() >= since.getTime()) cancels++;
      continue;
    }
    if (pr.orderId && byId.has(pr.orderId)) {
      const had = perPkg.get(pr.orderId);
      if (!had) perPkg.set(pr.orderId, pr);
      else perPkg.set(pr.orderId, { ...had, kind: mergeKind(had.kind, pr.kind), escalated: had.escalated || pr.escalated, refunded: Math.max(had.refunded ?? 0, pr.refunded ?? 0) || null });
    } else if (!pr.orderId && pr.openedAt.getTime() >= since.getTime()) unmatched++;
  }
  const tally = (map: Map<string, Tally>, key: string, label: string) => {
    let t = map.get(key);
    if (!t) map.set(key, (t = { key, label, shipped: 0, problems: 0, notReceived: 0, damaged: 0 }));
    return t;
  };
  const venues = new Map<string, Tally>();
  const methods = new Map<string, Tally>();
  const months = new Map<string, Tally>();
  for (const p of inPeriod) {
    const pr = perPkg.get(p.id);
    const m = shipMethod(p);
    const mo = monthOf(p.shippedAt);
    for (const t of [tally(venues, p.venue, venueLabel(p.venue)), tally(methods, m, METHOD_LABEL[m]), tally(months, mo, monthLabel(mo))]) {
      t.shipped++;
      if (!pr) continue;
      t.problems++;
      if (pr.kind === "not_received") t.notReceived++;
      if (pr.kind === "damaged") t.damaged++;
    }
  }
  const counted = [...perPkg.values()];
  const byKind = PROBLEM_KINDS.filter((k) => k !== "cancel")
    .map((kind) => {
      const of = counted.filter((p) => p.kind === kind);
      return { kind, label: KIND_LABEL[kind], n: of.length, escalated: of.filter((p) => p.escalated).length, refunded: Math.round(of.reduce((a, p) => a + (p.refunded ?? 0), 0) * 100) / 100 };
    })
    .filter((r) => r.n > 0);
  const METHOD_ORDER: ShipMethod[] = ["ese", "tracked", "pirate_ship", "unknown"];
  return {
    shipped: inPeriod.length,
    withProblem: counted.length,
    byKind,
    byVenue: [...venues.values()].sort((a, b) => b.shipped - a.shipped),
    byMethod: METHOD_ORDER.map((m) => methods.get(m)).filter((t): t is Tally => !!t),
    byMonth: [...months.values()].sort((a, b) => (a.key < b.key ? 1 : -1)),
    unmatched,
    cancels,
    refunded: Math.round(counted.reduce((a, p) => a + (p.refunded ?? 0), 0) * 100) / 100,
    escalated: counted.filter((p) => p.escalated).length,
    counted: counted.map((p) => p.id),
  };
}
