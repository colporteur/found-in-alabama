// What the Chrome extension read on Depop / Poshmark / Whatnot → inbox
// cases and messages (Phase COMMS-4). Writes comms_cases / comms_messages
// only. Nothing is sent anywhere from here.

import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { commsActions, commsCases, commsMessages } from "@/db/schema";
import { previewOf } from "./ebay-core";
import { recomputeCase } from "./sync";
import {
  FIRST_SEEN_DAYS, listSig, messageIds, orderTimes, parseVenueTime, planOpens,
  type ExtListItem, type ExtThread, type KnownCase, type ReadVenue,
} from "./ext-core";

type CaseLite = { id: string; state: string; extSig: string | null; extCheckedAt: Date | null; venueThreadId: string };

async function casesByKey(venue: string, keys: string[]): Promise<Map<string, CaseLite>> {
  const out = new Map<string, CaseLite>();
  if (!keys.length) return out;
  const rows = await db
    .select({ id: commsCases.id, state: commsCases.state, extSig: commsCases.extSig, extCheckedAt: commsCases.extCheckedAt, venueThreadId: commsCases.venueThreadId })
    .from(commsCases)
    .where(and(eq(commsCases.venue, venue), inArray(commsCases.venueThreadId, keys)));
  for (const r of rows) out.set(r.venueThreadId, r);
  return out;
}

const kindFor = (venue: string) => (venue === "poshmark" ? "comment" : "message");

/**
 * The case for a conversation, made if need be. A case the notification
 * emails already opened for the same buyer (Poshmark's emails name the
 * buyer but carry no text) is taken over rather than doubled.
 */
async function findOrCreate(venue: ReadVenue, o: { key: string; user: string; title?: string | null; url?: string | null; refType?: string | null; refId?: string | null }): Promise<{ id: string; created: boolean } | null> {
  const [hit] = await db.select({ id: commsCases.id }).from(commsCases).where(and(eq(commsCases.venue, venue), eq(commsCases.venueThreadId, o.key))).limit(1);
  if (hit) return { id: hit.id, created: false };
  const adopt = (await db.execute(sql`
    SELECT id FROM comms_cases
    WHERE venue = ${venue} AND kind IN ('message', 'comment') AND lower(buyer_username) = lower(${o.user})
      AND venue_thread_id !~ '^(dm|pm)[|]' AND state <> 'resolved'
    ORDER BY last_message_at DESC NULLS LAST LIMIT 1
  `)) as unknown as { rows?: { id: string }[] };
  const old = adopt.rows?.[0]?.id;
  if (old) {
    await db.update(commsCases).set({ venueThreadId: o.key }).where(eq(commsCases.id, old));
    return { id: old, created: false };
  }
  const [made] = await db
    .insert(commsCases)
    .values({ venue, kind: kindFor(venue), venueThreadId: o.key, buyerUsername: o.user, title: o.title ?? null, openUrl: o.url ?? null, refType: o.refType ?? null, refId: o.refId ?? null })
    .onConflictDoNothing()
    .returning({ id: commsCases.id });
  if (made) return { id: made.id, created: true };
  const [again] = await db.select({ id: commsCases.id }).from(commsCases).where(and(eq(commsCases.venue, venue), eq(commsCases.venueThreadId, o.key))).limit(1);
  return again ? { id: again.id, created: false } : null;
}

/** A conversation first seen with nothing recent in it is filed, not flagged. */
async function fileIfOld(caseId: string, created: boolean): Promise<void> {
  if (!created) return;
  await db
    .update(commsCases)
    .set({ state: "resolved", resolvedAt: new Date(), updatedBy: "older conversation" })
    .where(and(eq(commsCases.id, caseId), eq(commsCases.state, "needs_reply"), sql`${commsCases.lastInboundAt} < now() - interval '7 days'`));
}

export type ListResult = { open: { key: string; user: string; url: string }[]; cases: number; messagesAdded: number };

/** A venue's conversation list. Returns the conversations to read in full. */
export async function ingestList(venue: ReadVenue, items: ExtListItem[]): Promise<ListResult> {
  const now = new Date();
  let added = 0;
  let cases = 0;

  if (venue === "poshmark") {
    // Each row is a buyer's comment in full: store it now, oldest first.
    const fresh = items.filter((it) => it.isMessage && it.preview);
    const byKey = new Map<string, ExtListItem[]>();
    for (const it of [...fresh].reverse()) byKey.set(it.key, [...(byKey.get(it.key) ?? []), it]);
    const existing = await casesByKey(venue, [...byKey.keys()]);
    for (const [key, rows] of byKey) {
      const newest = rows[rows.length - 1];
      const at = parseVenueTime(venue, newest.timeText, null, now);
      if (!existing.has(key) && at && now.getTime() - at.getTime() > FIRST_SEEN_DAYS * 86400_000) continue;
      const c = await findOrCreate(venue, newest);
      if (!c) continue;
      if (c.created) cases++;
      const msgs = rows.map((r) => ({ dir: "in" as const, body: r.preview, sender: r.user, timeText: r.timeText }));
      added += await storeMessages(venue, c.id, msgs, now);
      await fileIfOld(c.id, c.created);
    }
  }

  const keys = [...new Set(items.map((i) => i.key))];
  const have = await casesByKey(venue, keys);
  const known = new Map<string, KnownCase>();
  for (const [k, c] of have) known.set(k, { state: c.state, sig: c.extSig, checkedAt: c.extCheckedAt });
  const first = new Map<string, ExtListItem>();
  for (const it of items) if (!first.has(it.key)) first.set(it.key, it);
  const open = planOpens(venue, [...first.values()], known, now).map((key) => ({ key, user: first.get(key)!.user, url: first.get(key)!.url }));
  return { open, cases, messagesAdded: added };
}

async function storeMessages(venue: string, caseId: string, messages: ExtThread["messages"], now: Date): Promise<number> {
  if (!messages.length) return 0;
  const ids = messageIds(messages);
  const rows = await db.select({ vid: commsMessages.venueMessageId, sentAt: commsMessages.sentAt }).from(commsMessages).where(and(eq(commsMessages.caseId, caseId), inArray(commsMessages.venueMessageId, ids)));
  const had = new Map(rows.map((r) => [r.vid, r.sentAt]));
  const times = orderTimes(messages, ids.map((id) => had.get(id) ?? null), venue, now);
  let added = 0;
  for (let i = 0; i < messages.length; i++) {
    if (had.has(ids[i])) continue;
    const m = messages[i];
    const ins = await db
      .insert(commsMessages)
      .values({ caseId, source: "extension", direction: m.dir, venueMessageId: ids[i], sender: m.dir === "out" ? "you" : m.sender ?? null, body: m.body, sentAt: times[i] })
      .onConflictDoNothing()
      .returning({ id: commsMessages.id });
    added += ins.length;
  }
  if (added) {
    // The real text is here now; the email's "open it to read" stand-in can go.
    await db.execute(sql`DELETE FROM comms_messages WHERE case_id = ${caseId} AND source = 'email' AND body ~ '^[(].*email doesn.t include the'`);
    await recomputeCase(caseId);
  }
  return added;
}

export type ThreadResult = { caseId: string | null; added: number };

/** One conversation read in full (list key + its messages, oldest first). */
export async function ingestThread(venue: ReadVenue, t: ExtThread, listItem?: { preview: string; timeText: string } | null): Promise<ThreadResult> {
  const now = new Date();
  const c = await findOrCreate(venue, t);
  if (!c) return { caseId: null, added: 0 };
  const added = await storeMessages(venue, c.id, t.messages, now);
  const latest = t.messages[t.messages.length - 1];
  await db
    .update(commsCases)
    .set({
      extCheckedAt: now,
      ...(listItem ? { extSig: listSig(venue, listItem) } : {}),
      ...(t.user ? { buyerUsername: t.user } : {}),
      ...(t.title ? { title: t.title } : {}),
      ...(t.url ? { openUrl: t.url } : {}),
      ...(t.refId ? { refType: t.refType ?? null, refId: t.refId } : {}),
      ...(latest ? { preview: previewOf(latest.body) } : {}),
    })
    .where(eq(commsCases.id, c.id));
  await recomputeCase(c.id);
  await fileIfOld(c.id, c.created);
  await settleSeenReplies(c.id, t.messages);
  return { caseId: c.id, added };
}

const opening = (s: string) => s.replace(/^@[\w.-]+\s+/, "").replace(/\s+/g, " ").trim().slice(0, 50).toLowerCase();

/**
 * A desk reply that was left unconfirmed, or that Todd sent by hand after
 * the extension gave up waiting, is settled the moment a read shows it in
 * the conversation.
 */
async function settleSeenReplies(caseId: string, messages: ExtThread["messages"]): Promise<void> {
  const mine = messages.filter((m) => m.dir === "out").slice(-3).map((m) => opening(m.body));
  if (!mine.length) return;
  const open = await db.select().from(commsActions).where(and(eq(commsActions.caseId, caseId), inArray(commsActions.status, ["sending", "failed"])));
  for (const a of open) {
    if (!mine.includes(opening(a.body))) continue;
    await db.update(commsActions).set({ status: "sent", finishedAt: new Date(), note: "Seen in the conversation" }).where(eq(commsActions.id, a.id));
    await db.update(commsCases).set({ draftText: null, draftBy: null, draftAt: null }).where(eq(commsCases.id, caseId));
  }
}
