// The desk queue (Phase COMMS-4): replies Todd approved for a marketplace
// that has no API. Approving only queues; the Chrome extension on his PC
// carries each one out in his own signed-in tab and reports back.
//
// A reply is handed to the extension once. If it can't confirm the reply
// went out, the action stays "sending" and waits for Todd to look — it is
// never sent a second time on a guess.

import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { appSettings, commsActions, commsCases } from "@/db/schema";
import { queueProblem } from "./ext-core";

export type ActionRow = typeof commsActions.$inferSelect;
export type QueueResult = { ok: true; id: string } | { ok: false; error: string };

const HEARTBEAT_KEY = "commsExtSeen";

/** Approve a reply for the desk. Replaces a reply still waiting on the same case. */
export async function queueReply(caseId: string, text: string, who: string): Promise<QueueResult> {
  const [c] = await db.select().from(commsCases).where(eq(commsCases.id, caseId)).limit(1);
  if (!c) return { ok: false, error: "Case not found." };
  const problem = queueProblem(c.venue, c.kind, text);
  if (problem) return { ok: false, error: problem };
  if (!c.openUrl || !/^https:\/\//.test(c.openUrl)) return { ok: false, error: "This case has no link to its page on the marketplace yet, so the desk sender can't find it. Use Copy and open." };
  const body = text.trim();
  const open = await db.select().from(commsActions).where(and(eq(commsActions.caseId, caseId), inArray(commsActions.status, ["queued", "sending"])));
  if (open.some((a) => a.status === "sending")) return { ok: false, error: "A reply to this buyer is being sent, or wasn't confirmed. Settle that one first." };
  // What was approved is what shows in the reply box until it is sent.
  await db.update(commsCases).set({ draftText: body, draftBy: who, draftAt: new Date() }).where(eq(commsCases.id, caseId));
  if (open[0]) {
    await db.update(commsActions).set({ body, approvedBy: who, approvedAt: new Date(), note: null }).where(eq(commsActions.id, open[0].id));
    return { ok: true, id: open[0].id };
  }
  const [row] = await db.insert(commsActions).values({ caseId, venue: c.venue, body, approvedBy: who }).returning({ id: commsActions.id });
  return { ok: true, id: row.id };
}

export async function actionsForCase(caseId: string): Promise<ActionRow[]> {
  try {
    return await db.select().from(commsActions).where(eq(commsActions.caseId, caseId)).orderBy(desc(commsActions.createdAt)).limit(5);
  } catch {
    return []; // table not migrated yet
  }
}

/** Cancel a waiting reply, or put an unconfirmed / failed one back in the queue. */
export async function settleAction(id: string, to: "cancelled" | "queued" | "sent", who: string): Promise<boolean> {
  const from = to === "cancelled" ? ["queued", "sending", "failed"] : ["sending", "failed"];
  const rows = await db
    .update(commsActions)
    .set({ status: to, note: to === "sent" ? `Marked sent by ${who}` : to === "queued" ? null : `Cancelled by ${who}`, finishedAt: to === "queued" ? null : new Date() })
    .where(and(eq(commsActions.id, id), inArray(commsActions.status, from)))
    .returning({ caseId: commsActions.caseId });
  if (rows[0] && to === "sent") await afterSent(rows[0].caseId, who);
  return rows.length > 0;
}

async function afterSent(caseId: string, who: string): Promise<void> {
  const now = new Date();
  await db.update(commsCases).set({ draftText: null, draftBy: null, draftAt: null, updatedBy: who, updatedAt: now }).where(eq(commsCases.id, caseId));
  // Waiting on the buyer now, unless Todd already filed it.
  await db.update(commsCases).set({ state: "waiting" }).where(and(eq(commsCases.id, caseId), eq(commsCases.state, "needs_reply")));
}

export type DeskItem = { id: string; caseId: string; venue: string; body: string; buyer: string | null; title: string | null; url: string; key: string; approvedAt: string };

/** What the extension should carry out, oldest approval first. */
export async function deskQueue(): Promise<DeskItem[]> {
  const rows = await db
    .select({ a: commsActions, buyer: commsCases.buyerUsername, title: commsCases.title, url: commsCases.openUrl, key: commsCases.venueThreadId })
    .from(commsActions)
    .innerJoin(commsCases, eq(commsCases.id, commsActions.caseId))
    .where(eq(commsActions.status, "queued"))
    .orderBy(asc(commsActions.approvedAt))
    .limit(25);
  return rows
    .filter((r) => r.url && /^https:\/\//.test(r.url))
    .map((r) => ({ id: r.a.id, caseId: r.a.caseId, venue: r.a.venue, body: r.a.body, buyer: r.buyer, title: r.title, url: r.url!, key: r.key, approvedAt: r.a.approvedAt.toISOString() }));
}

/** Hand one reply to the extension. False if it is no longer waiting. */
export async function claimAction(id: string): Promise<boolean> {
  const rows = await db
    .update(commsActions)
    .set({ status: "sending", startedAt: new Date(), attempts: sql`${commsActions.attempts} + 1` })
    .where(and(eq(commsActions.id, id), eq(commsActions.status, "queued")))
    .returning({ id: commsActions.id });
  return rows.length > 0;
}

export type DeskOutcome = "sent" | "not_sent" | "unconfirmed";

/**
 * The extension's report.
 *   sent         the reply is showing in the conversation
 *   not_sent     nothing went out (page missing, box wouldn't take the text,
 *                Todd didn't press send) — back in the queue or failed
 *   unconfirmed  send was pressed but the reply didn't show; stays "sending"
 */
export async function finishAction(id: string, outcome: DeskOutcome, note: string | null, retry: boolean): Promise<boolean> {
  const [a] = await db.select().from(commsActions).where(and(eq(commsActions.id, id), eq(commsActions.status, "sending"))).limit(1);
  if (!a) return false;
  const now = new Date();
  const clean = note ? note.slice(0, 300) : null;
  if (outcome === "sent") {
    await db.update(commsActions).set({ status: "sent", finishedAt: now, note: clean }).where(eq(commsActions.id, id));
    await afterSent(a.caseId, "desk extension");
  } else if (outcome === "not_sent") {
    const again = retry && a.attempts < 3;
    await db.update(commsActions).set({ status: again ? "queued" : "failed", finishedAt: again ? null : now, note: clean }).where(eq(commsActions.id, id));
  } else {
    await db.update(commsActions).set({ note: clean ?? "Send was pressed but the reply didn't show up." }).where(eq(commsActions.id, id));
  }
  return true;
}

/** Failed, or handed to the extension more than four minutes ago and never confirmed. */
const ATTENTION = sql`(status = 'failed' OR (status = 'sending' AND started_at < now() - interval '4 minutes')) AND created_at > now() - interval '14 days'`;

export type DeskCounts = { queued: number; attention: number; attentionCaseId: string | null };

export async function deskCounts(): Promise<DeskCounts> {
  try {
    const res = (await db.execute(sql`
      SELECT count(*) FILTER (WHERE status = 'queued')::int AS queued,
             count(*) FILTER (WHERE ${ATTENTION})::int AS attention,
             (SELECT case_id FROM comms_actions WHERE ${ATTENTION} ORDER BY created_at LIMIT 1) AS attention_case
      FROM comms_actions
    `)) as unknown as { rows?: { queued: number; attention: number; attention_case: string | null }[] };
    return { queued: Number(res.rows?.[0]?.queued ?? 0), attention: Number(res.rows?.[0]?.attention ?? 0), attentionCaseId: res.rows?.[0]?.attention_case ?? null };
  } catch {
    return { queued: 0, attention: 0, attentionCaseId: null };
  }
}

/** The extension checks in about once a minute while Chrome is open. */
export async function markDeskSeen(version: string | null): Promise<void> {
  const value = { at: new Date().toISOString(), version: version ? version.slice(0, 20) : null };
  await db.insert(appSettings).values({ key: HEARTBEAT_KEY, value, updatedAt: new Date() }).onConflictDoUpdate({ target: appSettings.key, set: { value, updatedAt: new Date() } });
}

export async function deskSeen(): Promise<{ at: string; version: string | null } | null> {
  const [row] = await db.select().from(appSettings).where(eq(appSettings.key, HEARTBEAT_KEY)).limit(1);
  const v = row?.value as { at?: string; version?: string | null } | undefined;
  return v?.at ? { at: v.at, version: v.version ?? null } : null;
}
