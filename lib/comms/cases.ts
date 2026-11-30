// Reads and actions behind /admin/inbox (Phase COMMS-1).

import { and, asc, desc, eq, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import { commsCases, commsMessages } from "@/db/schema";
import { sellApi } from "@/lib/ebay/sell-api";
import { hasGrantedScope, MESSAGE_SCOPE } from "@/lib/ebay/oauth";
import { replyProblem, type CaseState } from "./ebay-core";
import { recomputeCase } from "./sync";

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

export async function listCases(tab: CaseTab, limit = 100): Promise<{ cases: CaseRow[]; counts: Record<string, number> }> {
  const [cases, countRes] = await Promise.all([
    db
      .select()
      .from(commsCases)
      .where(eq(commsCases.state, tab))
      // Needs reply: longest-waiting buyer first. Others: newest first.
      .orderBy(tab === "needs_reply" ? asc(commsCases.lastInboundAt) : desc(commsCases.lastMessageAt))
      .limit(limit),
    db.execute(sql`SELECT state, count(*)::int AS n FROM comms_cases GROUP BY state`),
  ]);
  const counts: Record<string, number> = {};
  for (const r of ((countRes as unknown as { rows?: { state: string; n: number }[] }).rows ?? [])) counts[r.state] = Number(r.n);
  return { cases, counts };
}

export type OrderContext = {
  id: string;
  venueOrderId: string | null;
  status: string;
  soldAt: string | null;
  shippedAt: string | null;
  trackingNumber: string | null;
  carrier: string | null;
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
};

const iso = (v: unknown): string | null => (v == null ? null : v instanceof Date ? v.toISOString() : `${String(v).replace(" ", "T")}Z`);

export async function getCase(id: string): Promise<CaseDetail | null> {
  const [c] = await db.select().from(commsCases).where(eq(commsCases.id, id)).limit(1);
  if (!c) return null;
  const messages = await db.select().from(commsMessages).where(eq(commsMessages.caseId, id)).orderBy(asc(commsMessages.sentAt), asc(commsMessages.createdAt));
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
        orderTotal: r.order_total == null ? null : String(r.order_total),
        matchesListing: !!r.matches,
        lines: (r.lines as OrderContext["lines"]) ?? [],
      }));
    } catch {
      orders = []; // ship tables not migrated on this database
    }
    const res2 = (await db.execute(sql`
      SELECT count(*)::int AS n FROM comms_cases WHERE venue = ${c.venue} AND lower(buyer_username) = lower(${c.buyerUsername}) AND id <> ${id}
    `)) as { rows?: { n: number }[] };
    buyerCaseCount = Number(res2.rows?.[0]?.n ?? 0);
  }
  return { c, messages, orders, buyerOrderCount, buyerCaseCount };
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
