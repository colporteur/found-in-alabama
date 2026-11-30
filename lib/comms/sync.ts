// Pull eBay conversations into comms_cases / comms_messages (Phase COMMS-1).
// Read-only against eBay. A buyer thread is re-fetched only when its newest
// message id changed, so a quiet run costs one or two list calls.

import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { commsCases, commsMessages } from "@/db/schema";
import { sellApi, SellApiError } from "@/lib/ebay/sell-api";
import { htmlToText } from "@/lib/sales/parse";
import { hasGrantedScope, MESSAGE_SCOPE } from "@/lib/ebay/oauth";
import {
  directionOf, isSignOff, nextState, noticeNeedsAttention, otherParty, parseDate, previewOf, sellerUsername,
  type CaseState, type EbayConversation, type EbayMessage,
} from "./ebay-core";

const BASE = "/commerce/message/v1";
const PAGE = 50;
const MAX_PAGES = 10;
const MAX_THREAD_FETCHES = 40;
/** How far back the conversation list looks. */
const LOOKBACK_DAYS = 180;

export type CommsSyncResult = {
  configured: boolean;
  listed: number;
  total: number | null;
  threadsFetched: number;
  messagesAdded: number;
  notices: number;
  noticesListed: number;
  noticeBodies: number;
  skipped: number;
  errors: string[];
};

type ListResponse = { conversations?: EbayConversation[]; total?: number; next?: string };
type ThreadResponse = { messages?: EbayMessage[]; total?: number };

async function listConversations(type: "FROM_MEMBERS" | "FROM_EBAY", pages: number) {
  const out: EbayConversation[] = [];
  let total: number | null = null;
  let useStart = true;
  const start = new Date(Date.now() - LOOKBACK_DAYS * 86400_000).toISOString();
  for (let p = 0; p < pages; p++) {
    const qs = new URLSearchParams({ conversation_type: type, limit: String(PAGE), offset: String(p * PAGE) });
    if (type === "FROM_MEMBERS" && useStart) qs.set("start_time", start);
    let res: ListResponse;
    try {
      res = await sellApi<ListResponse>(`${BASE}/conversation?${qs}`);
    } catch (err) {
      // The date filter is optional; if eBay rejects its format, list without it.
      if (!(useStart && type === "FROM_MEMBERS" && err instanceof SellApiError && err.status === 400)) throw err;
      useStart = false;
      qs.delete("start_time");
      res = await sellApi<ListResponse>(`${BASE}/conversation?${qs}`);
    }
    const batch = res.conversations ?? [];
    out.push(...batch);
    total = res.total ?? total;
    if (batch.length < PAGE || (total != null && out.length >= total)) break;
  }
  return { conversations: out, total };
}

async function fetchThread(conversationId: string, type: "FROM_MEMBERS" | "FROM_EBAY" = "FROM_MEMBERS"): Promise<EbayMessage[]> {
  const out: EbayMessage[] = [];
  for (let offset = 0; offset < 200; offset += PAGE) {
    const qs = new URLSearchParams({ conversation_type: type, limit: String(PAGE), offset: String(offset) });
    const res = await sellApi<ThreadResponse>(`${BASE}/conversation/${encodeURIComponent(conversationId)}?${qs}`);
    const batch = res.messages ?? [];
    out.push(...batch);
    if (batch.length < PAGE) break;
  }
  return out;
}

/** Store a thread's messages and move the case to the state they imply. */
export async function applyThread(caseId: string, messages: EbayMessage[], seller: string): Promise<number> {
  let added = 0;
  for (const m of messages) {
    if (!m.messageId) continue;
    const rows = await db
      .insert(commsMessages)
      .values({
        caseId,
        source: "ebay_api",
        direction: directionOf(m, seller),
        venueMessageId: m.messageId,
        sender: m.senderUsername ?? null,
        subject: m.subject ?? null,
        body: m.messageBody ?? null,
        media: (m.messageMedia ?? []).map((x) => ({ name: x.mediaName, type: x.mediaType, url: x.mediaUrl })),
        sentAt: parseDate(m.createdDate),
      })
      .onConflictDoNothing()
      .returning({ id: commsMessages.id });
    added += rows.length;
  }
  await recomputeCase(caseId);
  return added;
}

/** Re-derive the case's timestamps, preview and state from its stored messages. */
export async function recomputeCase(caseId: string): Promise<void> {
  const [c] = await db.select().from(commsCases).where(eq(commsCases.id, caseId)).limit(1);
  if (!c) return;
  const res = (await db.execute(sql`
    SELECT max(sent_at) FILTER (WHERE direction = 'in') AS last_in,
           max(sent_at) FILTER (WHERE direction = 'out') AS last_out,
           (SELECT body FROM comms_messages WHERE case_id = ${caseId} ORDER BY sent_at DESC NULLS LAST LIMIT 1) AS latest_body,
           (SELECT body FROM comms_messages WHERE case_id = ${caseId} AND direction = 'in' ORDER BY sent_at DESC NULLS LAST LIMIT 1) AS latest_in_body
    FROM comms_messages WHERE case_id = ${caseId}
  `)) as unknown as { rows?: { last_in: Date | string | null; last_out: Date | string | null; latest_body: string | null; latest_in_body: string | null }[] };
  const r = res.rows?.[0];
  if (!r) return;
  const asDate = (v: Date | string | null) => (v == null ? null : v instanceof Date ? v : new Date(`${String(v).replace(" ", "T")}Z`));
  const lastIn = asDate(r.last_in);
  const lastOut = asDate(r.last_out);
  const state = nextState({ current: c.state as CaseState, lastInboundAt: lastIn, lastOutboundAt: lastOut, resolvedAt: c.resolvedAt, inboundIsSignOff: c.kind === "message" && isSignOff(r.latest_in_body) });
  const lastMessageAt = [lastIn, lastOut].filter((x): x is Date => !!x).sort((a, b) => b.getTime() - a.getTime())[0] ?? c.lastMessageAt;
  await db
    .update(commsCases)
    .set({ lastInboundAt: lastIn, lastOutboundAt: lastOut, lastMessageAt, preview: previewOf(r.latest_body) ?? c.preview, state, updatedAt: new Date() })
    .where(eq(commsCases.id, caseId));
}

/** eBay's notices are HTML emails; keep readable text only. */
function noticeText(body: string | null | undefined): string | null {
  if (!body) return null;
  const t = (/<[a-z][^>]*>/i.test(body) ? htmlToText(body) : body).replace(/\n{3,}/g, "\n\n").trim();
  return t ? t.slice(0, 20000) : null;
}

const MAX_NOTICE_FETCHES = 15;

/** Fill in the text of notices stored without one (eBay's list omits it). */
async function fillNoticeBodies(result: CommsSyncResult): Promise<void> {
  const res = (await db.execute(sql`
    SELECT c.id, c.venue_thread_id
    FROM comms_cases c
    WHERE c.venue = 'ebay' AND c.kind = 'ebay_notice'
      AND NOT EXISTS (SELECT 1 FROM comms_messages m WHERE m.case_id = c.id AND coalesce(m.body, '') <> '')
      AND coalesce(c.note, '') <> 'no-body'
    ORDER BY (c.state = 'needs_reply') DESC, c.last_message_at DESC NULLS LAST
    LIMIT ${MAX_NOTICE_FETCHES}
  `)) as unknown as { rows?: { id: string; venue_thread_id: string }[] };
  for (const row of res.rows ?? []) {
    try {
      const messages = await fetchThread(row.venue_thread_id, "FROM_EBAY");
      let stored = 0;
      for (const m of messages) {
        const body = noticeText(m.messageBody);
        if (!m.messageId || !body) continue;
        await db
          .insert(commsMessages)
          .values({ caseId: row.id, source: "ebay_api", direction: "in", venueMessageId: m.messageId, sender: "eBay", subject: m.subject ?? null, body, sentAt: parseDate(m.createdDate) })
          .onConflictDoUpdate({ target: [commsMessages.caseId, commsMessages.venueMessageId], set: { body } });
        stored++;
      }
      if (stored) {
        // The placeholder row (no text) has served its purpose.
        await db.execute(sql`DELETE FROM comms_messages WHERE case_id = ${row.id} AND coalesce(body, '') = ''`);
        const latest = messages.map((m) => noticeText(m.messageBody)).filter(Boolean).pop();
        await db.update(commsCases).set({ preview: previewOf(latest) }).where(eq(commsCases.id, row.id));
        result.noticeBodies++;
      } else {
        // eBay has no text for this one; don't ask again every run.
        await db.update(commsCases).set({ note: "no-body" }).where(eq(commsCases.id, row.id));
      }
    } catch (err) {
      result.errors.push(`notice ${row.venue_thread_id}: ${explain(err)}`);
      break;
    }
  }
}

/** eBay's own error text (codes and messages only — no buyer data) alongside ours. */
function explain(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (!(err instanceof SellApiError) || !err.body) return msg;
  let detail = err.body;
  try {
    const j = JSON.parse(err.body) as { errors?: { errorId?: number; message?: string; longMessage?: string }[] };
    if (j.errors?.length) detail = j.errors.map((e) => `${e.errorId ?? ""} ${e.longMessage ?? e.message ?? ""}`.trim()).join("; ");
  } catch {
    // not JSON — show it raw
  }
  return `${msg.replace(/\?.*? failed/, " failed")} — eBay says: ${detail.slice(0, 400)}`;
}

export async function syncEbayMessages(): Promise<CommsSyncResult> {
  const result: CommsSyncResult = { configured: false, listed: 0, total: null, threadsFetched: 0, messagesAdded: 0, notices: 0, noticesListed: 0, noticeBodies: 0, skipped: 0, errors: [] };
  if (!(await hasGrantedScope(MESSAGE_SCOPE))) return result;
  result.configured = true;
  const seller = sellerUsername();

  // ── Buyer conversations ──
  try {
    const { conversations, total } = await listConversations("FROM_MEMBERS", MAX_PAGES);
    result.listed = conversations.length;
    result.total = total;
    for (const conv of conversations) {
      const threadId = conv.conversationId;
      if (!threadId) continue;
      const latestId = conv.latestMessage?.messageId ?? null;
      const [existing] = await db
        .select({ id: commsCases.id, latest: commsCases.latestVenueMessageId })
        .from(commsCases)
        .where(and(eq(commsCases.venue, "ebay"), eq(commsCases.venueThreadId, threadId)))
        .limit(1);
      if (existing && existing.latest === latestId) continue;
      if (result.threadsFetched >= MAX_THREAD_FETCHES) {
        result.skipped++;
        continue;
      }
      try {
        let caseId = existing?.id;
        if (!caseId) {
          const [row] = await db
            .insert(commsCases)
            .values({
              venue: "ebay",
              kind: "message",
              venueThreadId: threadId,
              buyerUsername: otherParty(conv.latestMessage, seller),
              title: conv.conversationTitle ?? null,
              refType: conv.referenceId ? (conv.referenceType ?? "LISTING").toLowerCase() : null,
              refId: conv.referenceId ?? null,
              createdAt: parseDate(conv.createdDate) ?? new Date(),
            })
            .onConflictDoNothing()
            .returning({ id: commsCases.id });
          caseId = row?.id;
          if (!caseId) continue;
        }
        const messages = await fetchThread(threadId);
        result.threadsFetched++;
        result.messagesAdded += await applyThread(caseId, messages, seller);
        const buyer = messages.map((m) => otherParty(m, seller)).find(Boolean) ?? otherParty(conv.latestMessage, seller);
        // Only after the thread is stored: a failed fetch is retried next run.
        await db
          .update(commsCases)
          .set({
            latestVenueMessageId: latestId,
            unread: conv.unreadCount ?? 0,
            title: conv.conversationTitle ?? undefined,
            ...(buyer ? { buyerUsername: buyer } : {}),
            ...(conv.referenceId ? { refId: conv.referenceId, refType: (conv.referenceType ?? "LISTING").toLowerCase() } : {}),
          })
          .where(eq(commsCases.id, caseId));
      } catch (err) {
        result.errors.push(`thread ${threadId}: ${explain(err)}`);
      }
    }
  } catch (err) {
    result.errors.push(`members: ${explain(err)}`);
  }

  // ── eBay's own notices: newest message only, no per-thread fetch ──
  try {
    const { conversations } = await listConversations("FROM_EBAY", 2);
    result.noticesListed = conversations.length;
    for (const conv of conversations) {
      const threadId = conv.conversationId;
      if (!threadId) continue;
      // eBay doesn't always attach the newest message to a notice; the
      // conversation itself is enough to file it.
      const m: EbayMessage = { ...(conv.latestMessage ?? {}) };
      if (!m.messageId) m.messageId = `conv:${threadId}`;
      const title = conv.conversationTitle ?? m.subject ?? null;
      const sentAt = parseDate(m.createdDate) ?? parseDate(conv.createdDate);
      const [row] = await db
        .insert(commsCases)
        .values({
          venue: "ebay",
          kind: "ebay_notice",
          state: noticeNeedsAttention(title) ? "needs_reply" : "resolved",
          venueThreadId: threadId,
          title,
          refType: conv.referenceId ? (conv.referenceType ?? "LISTING").toLowerCase() : null,
          refId: conv.referenceId ?? null,
          latestVenueMessageId: m.messageId,
          lastInboundAt: sentAt,
          lastMessageAt: sentAt,
          preview: previewOf(noticeText(m.messageBody)),
          createdAt: parseDate(conv.createdDate) ?? new Date(),
        })
        .onConflictDoNothing()
        .returning({ id: commsCases.id });
      if (!row) continue;
      result.notices++;
      await db
        .insert(commsMessages)
        .values({ caseId: row.id, source: "ebay_api", direction: "in", venueMessageId: m.messageId, sender: "eBay", subject: m.subject ?? title, body: noticeText(m.messageBody), sentAt })
        .onConflictDoNothing();
    }
  } catch (err) {
    result.errors.push(`notices: ${explain(err)}`);
  }
  try {
    await fillNoticeBodies(result);
  } catch (err) {
    result.errors.push(`notice text: ${explain(err)}`);
  }
  return result;
}
