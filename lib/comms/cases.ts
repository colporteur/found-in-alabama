// Reads and actions behind /admin/inbox (Phase COMMS-1).

import { labelVias } from "@/lib/fulfillment/labels";
import { and, asc, eq, inArray, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import { commsCases, commsMessages } from "@/db/schema";
import { sellApi } from "@/lib/ebay/sell-api";
import { hasGrantedScope, MESSAGE_SCOPE } from "@/lib/ebay/oauth";
import { replyProblem, type CaseState } from "./ebay-core";
import { recomputeCase } from "./sync";
import { buyingReady } from "@/lib/buying/offers";

const iso = (v: unknown): string | null => (v == null ? null : v instanceof Date ? v.toISOString() : `${String(v).replace(" ", "T")}Z`);

export const CASE_TABS = ["needs_reply", "waiting", "resolved"] as const;
export type CaseTab = (typeof CASE_TABS)[number];
export type CaseRow = typeof commsCases.$inferSelect;
export type MessageRow = typeof commsMessages.$inferSelect;

export async function commsReady(): Promise<{ tables: boolean; scope: boolean }> {
  let tables = true;
  try {
    await db.execute(sql`SELECT 1 FROM comms_cases LIMIT 1`);
  } catch {
    tables = false;
  }
  let scope = false;
  try {
    scope = await hasGrantedScope(MESSAGE_SCOPE);
  } catch {
    scope = false;
  }
  return { tables, scope };
}

export const CASE_SORTS = ["waiting", "newest", "oldest", "buyer", "item"] as const;
export type CaseSort = (typeof CASE_SORTS)[number];
/** "buying" = people offering to sell to Todd through the We buy forms (WE-BUY-1). */
export const CASE_KINDS = ["all", "buyers", "offers", "ebay", "buying"] as const;
export type CaseKindFilter = (typeof CASE_KINDS)[number];

/** Marketplaces whose conversations and offers are answered on their own site. */
const ANSWERED_THERE = new Set(["depop", "poshmark", "mercari", "whatnot", "hip", "etsy"]);

/**
 * The link for a list row's "Open on …" button: only for a buyer's
 * conversation or offer on a marketplace with no reply from the portal, and
 * only a plain https address (the value came from a marketplace page or email).
 */
export function venueLink(venue: string, kind: string, url: unknown): string | null {
  if (!ANSWERED_THERE.has(venue) || !["offer", "message", "comment"].includes(kind)) return null;
  return typeof url === "string" && /^https:\/\/[^\s<>"']+$/.test(url) ? url : null;
}

export type CaseListRow = {
  id: string;
  venue: string;
  kind: string;
  state: string;
  buyerUsername: string | null;
  title: string | null;
  preview: string | null;
  refId: string | null;
  lastInboundAt: string | null;
  lastMessageAt: string | null;
  dueAt: string | null;
  thumbUrl: string | null;
  /** The marketplace's own page for this conversation or offer, where it has to be answered there. */
  openUrl: string | null;
};

const ORDER_BY: Record<CaseSort, string> = {
  // Offers about to lapse first, then the longest-waiting buyer.
  waiting: "c.due_at ASC NULLS LAST, c.last_inbound_at ASC NULLS LAST",
  newest: "c.last_message_at DESC NULLS LAST",
  oldest: "c.last_message_at ASC NULLS LAST",
  buyer: "lower(c.buyer_username) ASC NULLS LAST, c.last_message_at DESC NULLS LAST",
  item: "lower(coalesce(l.title, c.title)) ASC NULLS LAST, c.last_message_at DESC NULLS LAST",
};

export function defaultSort(tab: CaseTab): CaseSort {
  // Needs reply: longest-waiting buyer first. Others: newest first.
  return tab === "needs_reply" ? "waiting" : "newest";
}

export async function listCases(
  tab: CaseTab,
  opts: { sort?: CaseSort; kind?: CaseKindFilter; q?: string | null; limit?: number } = {}
): Promise<{ cases: CaseListRow[]; counts: Record<string, number>; /** We buy submissions waiting on Todd */ buyingWaiting: number }> {
  const sort = opts.sort ?? defaultSort(tab);
  const kind = opts.kind ?? "all";
  const q = (opts.q ?? "").trim().slice(0, 80);
  const like = `%${q.replace(/[%_\\]/g, (ch) => `\\${ch}`)}%`;
  // A submission's first photo stands in for the listing photo. Left out
  // until migration 0067 has run, so the inbox never depends on it.
  const buyThumb = (await buyingReady()) ? sql`(SELECT b.photos->0->>'url' FROM buy_offers b WHERE b.case_id = c.id LIMIT 1)` : sql`NULL`;
  const [listRes, countRes, buyRes] = await Promise.all([
    db.execute(sql`
      SELECT c.id, c.venue, c.kind, c.state, c.buyer_username, c.title, c.preview, c.ref_id,
             c.last_inbound_at, c.last_message_at, c.due_at, c.open_url,
             CASE WHEN c.kind = 'buy_offer' THEN ${buyThumb} ELSE l.primary_image_url END AS thumb_url
      FROM comms_cases c
      LEFT JOIN ebay_listings l ON c.venue = 'ebay' AND l.item_id = c.ref_id
      WHERE c.state = ${tab}
        AND (${kind} = 'all' OR (${kind} = 'buyers' AND c.kind IN ('message', 'comment')) OR (${kind} = 'offers' AND c.kind = 'offer') OR (${kind} = 'ebay' AND c.kind = 'ebay_notice') OR (${kind} = 'buying' AND c.kind = 'buy_offer'))
        AND (${q} = '' OR c.buyer_username ILIKE ${like} OR c.title ILIKE ${like} OR c.preview ILIKE ${like} OR c.ref_id = ${q})
      ORDER BY ${sql.raw(ORDER_BY[sort])}
      LIMIT ${opts.limit ?? 200}
    `),
    db.execute(sql`SELECT state, count(*)::int AS n FROM comms_cases GROUP BY state`),
    db.execute(sql`SELECT count(*)::int AS n FROM comms_cases WHERE kind = 'buy_offer' AND state = 'needs_reply'`),
  ]);
  const buyingWaiting = Number(((buyRes as unknown as { rows?: { n: number }[] }).rows ?? [])[0]?.n ?? 0);
  const counts: Record<string, number> = {};
  for (const r of ((countRes as unknown as { rows?: { state: string; n: number }[] }).rows ?? [])) counts[r.state] = Number(r.n);
  const cases = ((listRes as unknown as { rows?: Record<string, unknown>[] }).rows ?? []).map((r) => ({
    id: String(r.id),
    venue: String(r.venue),
    kind: String(r.kind),
    state: String(r.state),
    buyerUsername: (r.buyer_username as string) ?? null,
    title: (r.title as string) ?? null,
    preview: (r.preview as string) ?? null,
    refId: (r.ref_id as string) ?? null,
    lastInboundAt: iso(r.last_inbound_at),
    lastMessageAt: iso(r.last_message_at),
    dueAt: iso(r.due_at),
    thumbUrl: (r.thumb_url as string) ?? null,
    openUrl: venueLink(String(r.venue), String(r.kind), r.open_url),
  }));
  return { cases, counts, buyingWaiting };
}

/** Move several cases at once. Nothing is sent to the venue. */
export async function setCasesState(ids: string[], state: CaseState, who: string): Promise<number> {
  const clean = ids.filter((x) => /^[0-9a-f-]{36}$/i.test(x)).slice(0, 500);
  if (!clean.length) return 0;
  const now = new Date();
  const rows = await db
    .update(commsCases)
    .set({ state, resolvedAt: state === "resolved" ? now : null, updatedBy: who, updatedAt: now })
    .where(inArray(commsCases.id, clean))
    .returning({ id: commsCases.id });
  return rows.length;
}

export type ListingContext = { itemId: string; title: string | null; sku: string | null; description: string | null; imageUrl: string | null; images: string[] };

export type OrderContext = {
  id: string;
  venueOrderId: string | null;
  status: string;
  soldAt: string | null;
  shippedAt: string | null;
  trackingNumber: string | null;
  carrier: string | null;
  /** "pirate_ship" when the Label Combiner handed this order to Pirate Ship; null = not known. */
  labelVia: string | null;
  orderTotal: string | null;
  matchesListing: boolean;
  lines: { title: string | null; ebayItemId: string | null; binSku: string | null; price: string | null }[];
};

export type CaseDetail = {
  c: CaseRow;
  messages: MessageRow[];
  orders: OrderContext[];
  buyerOrderCount: number;
  buyerCaseCount: number;
  listing: ListingContext | null;
};


export async function getCase(id: string): Promise<CaseDetail | null> {
  const [c] = await db.select().from(commsCases).where(eq(commsCases.id, id)).limit(1);
  if (!c) return null;
  const messages = await db.select().from(commsMessages).where(eq(commsMessages.caseId, id)).orderBy(asc(commsMessages.sentAt), asc(commsMessages.createdAt));
  let listing: ListingContext | null = null;
  if (c.venue === "ebay" && c.refId) {
    try {
      const lr = (await db.execute(sql`SELECT item_id, title, sku, description, primary_image_url, image_urls FROM ebay_listings WHERE item_id = ${c.refId} LIMIT 1`)) as unknown as { rows?: Record<string, unknown>[] };
      const r = lr.rows?.[0];
      if (r) {
        const all = Array.isArray(r.image_urls) ? (r.image_urls as unknown[]).filter((u): u is string => typeof u === "string" && /^https:\/\//.test(u)) : [];
        const primary = typeof r.primary_image_url === "string" && /^https:\/\//.test(r.primary_image_url) ? r.primary_image_url : all[0] ?? null;
        listing = { itemId: String(r.item_id), title: (r.title as string) ?? null, sku: (r.sku as string) ?? null, description: typeof r.description === "string" ? r.description : null, imageUrl: primary, images: all.filter((u) => u !== primary).slice(0, 11) };
      }
    } catch {
      listing = null;
    }
  }
  let orders: OrderContext[] = [];
  let buyerOrderCount = 0;
  let buyerCaseCount = 0;
  if (c.buyerUsername) {
    const ref = c.refId ?? "";
    try {
      const res = (await db.execute(sql`
        SELECT o.id, o.venue_order_id, o.status, o.sold_at, o.shipped_at, o.tracking_number, o.carrier, o.order_total,
               EXISTS (SELECT 1 FROM ship_order_lines l WHERE l.order_id = o.id AND l.ebay_item_id = ${ref}) AS matches,
               COALESCE((SELECT json_agg(json_build_object('title', l.title, 'ebayItemId', l.ebay_item_id, 'binSku', l.bin_sku, 'price', l.price))
                         FROM ship_order_lines l WHERE l.order_id = o.id), '[]'::json) AS lines,
               count(*) OVER () AS total
        FROM ship_orders o
        WHERE o.venue = ${c.venue} AND lower(o.buyer_username) = lower(${c.buyerUsername}) AND o.status <> 'merged'
        ORDER BY matches DESC, o.sold_at DESC NULLS LAST
        LIMIT 5
      `)) as { rows?: Record<string, unknown>[] };
      const rows = res.rows ?? [];
      buyerOrderCount = Number(rows[0]?.total ?? 0);
      orders = rows.map((r) => ({
        id: String(r.id),
        venueOrderId: (r.venue_order_id as string) ?? null,
        status: String(r.status),
        soldAt: iso(r.sold_at),
        shippedAt: iso(r.shipped_at),
        trackingNumber: (r.tracking_number as string) ?? null,
        carrier: (r.carrier as string) ?? null,
        labelVia: null,
        orderTotal: r.order_total == null ? null : String(r.order_total),
        matchesListing: !!r.matches,
        lines: (r.lines as OrderContext["lines"]) ?? [],
      }));
    } catch {
      orders = []; // ship tables not migrated on this database
    }
    if (c.venue === "ebay" && orders.length) {
      const vias = await labelVias(orders.map((o) => o.venueOrderId ?? ""));
      orders = orders.map((o) => ({ ...o, labelVia: (o.venueOrderId && vias.get(o.venueOrderId)) || null }));
    }
    const res2 = (await db.execute(sql`
      SELECT count(*)::int AS n FROM comms_cases WHERE venue = ${c.venue} AND lower(buyer_username) = lower(${c.buyerUsername}) AND id <> ${id}
    `)) as { rows?: { n: number }[] };
    buyerCaseCount = Number(res2.rows?.[0]?.n ?? 0);
  }
  return { c, messages, orders, buyerOrderCount, buyerCaseCount, listing };
}

export async function setCaseState(id: string, state: CaseState, who: string): Promise<boolean> {
  const now = new Date();
  const rows = await db
    .update(commsCases)
    .set({ state, resolvedAt: state === "resolved" ? now : null, updatedBy: who, updatedAt: now })
    .where(eq(commsCases.id, id))
    .returning({ id: commsCases.id });
  return rows.length > 0;
}

export type ReplyResult = { ok: true } | { ok: false; error: string };

/** Send Todd's reply into this case's own eBay conversation — nowhere else. */
export async function sendReply(id: string, text: string, who: string): Promise<ReplyResult> {
  const problem = replyProblem(text);
  if (problem) return { ok: false, error: problem };
  const [c] = await db.select().from(commsCases).where(and(eq(commsCases.id, id))).limit(1);
  if (!c) return { ok: false, error: "Case not found." };
  if (c.venue !== "ebay" || c.kind !== "message") return { ok: false, error: "Replies from here work on eBay buyer conversations only." };
  if (!(await hasGrantedScope(MESSAGE_SCOPE))) return { ok: false, error: "eBay hasn't granted messaging yet — reconnect eBay first." };
  const body = text.trim();
  let sent: { messageId?: string; createdDate?: string } | null;
  try {
    sent = await sellApi<{ messageId?: string; createdDate?: string }>("/commerce/message/v1/send_message", {
      method: "POST",
      body: { conversationId: c.venueThreadId, messageText: body },
    });
  } catch (err) {
    const detail = err && typeof err === "object" && "body" in err ? String((err as { body?: unknown }).body ?? "").slice(0, 300) : "";
    return { ok: false, error: `eBay refused the message: ${err instanceof Error ? err.message : String(err)}${detail ? ` — ${detail}` : ""}` };
  }
  const sentAt = (sent?.createdDate && new Date(sent.createdDate)) || new Date();
  await db
    .insert(commsMessages)
    .values({
      caseId: id,
      source: "portal",
      direction: "out",
      // Same id the next sync will see, so it isn't stored twice.
      venueMessageId: sent?.messageId ?? `portal:${Date.now()}`,
      sender: "you",
      body,
      sentAt: Number.isNaN(sentAt.getTime()) ? new Date() : sentAt,
      sentBy: who,
    })
    .onConflictDoNothing();
  await db.update(commsCases).set({ draftText: null, draftBy: null, draftAt: null }).where(eq(commsCases.id, id));
  await recomputeCase(id);
  return { ok: true };
}

/**
 * Clear a backlog: re-apply the sign-off rule to everything in Needs reply,
 * then resolve what has waited longer than `days`. Nothing is sent to eBay
 * and any case can be moved back by hand.
 */
export async function resolveOlderThan(days: number, who: string): Promise<{ signOffs: number; aged: number }> {
  const before = await db.select({ id: commsCases.id }).from(commsCases).where(eq(commsCases.state, "needs_reply"));
  for (const c of before) await recomputeCase(c.id);
  const after = await db.select({ id: commsCases.id }).from(commsCases).where(eq(commsCases.state, "needs_reply"));
  const now = new Date();
  const cutoff = new Date(now.getTime() - days * 86400_000);
  const aged = await db
    .update(commsCases)
    .set({ state: "resolved", resolvedAt: now, updatedBy: who, updatedAt: now })
    .where(and(eq(commsCases.state, "needs_reply"), lt(commsCases.lastInboundAt, cutoff)))
    .returning({ id: commsCases.id });
  return { signOffs: before.length - after.length, aged: aged.length };
}

/** Keep a prepared reply on the case for Todd to review in the portal. Sends nothing. */
export async function saveDraft(id: string, text: string | null, who: string): Promise<boolean> {
  const t = (text ?? "").trim().slice(0, 4000);
  const rows = await db
    .update(commsCases)
    .set({ draftText: t || null, draftBy: t ? who : null, draftAt: t ? new Date() : null })
    .where(eq(commsCases.id, id))
    .returning({ id: commsCases.id });
  return rows.length > 0;
}
