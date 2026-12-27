// The inbox's Junk button (JUNK-1). Pressing Junk files the case, keeps it as
// a sample, and turns its subject into a filter that works from then on.
// Claude reads the samples through the connector and suggests broader
// filters; those wait until Todd turns them on. Nothing is deleted, and no
// email or marketplace is touched: filtered mail is listed in Activity.
//
// Everything here answers "no filters" until migration 0082 has run.

import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { commsCases, commsJunkHits, commsJunkRules, commsJunkSamples } from "@/db/schema";
import { classifyNotification } from "./classify";
import { noticeNeedsAttention } from "./ebay-core";
import { FILTER_KINDS, JUNK_KINDS, findRule, isProtected, matches, patternFrom, patternProblem, tidyPattern, type JunkRule } from "./junk-core";

export const NOT_READY = "The junk tables aren't in the database yet. Run npm run db:migrate first.";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Turning a filter off puts back what it caught this recently. */
const PUT_BACK_DAYS = 14;

type Rows<T> = { rows?: T[] };
const rowsOf = <T,>(r: unknown): T[] => (r as Rows<T>).rows ?? [];
const iso = (v: unknown): string | null => (v == null ? null : v instanceof Date ? v.toISOString() : `${String(v).replace(" ", "T")}Z`);

export async function junkReady(): Promise<boolean> {
  try {
    await db.execute(sql`SELECT 1 FROM comms_junk_rules LIMIT 1`);
    return true;
  } catch {
    return false;
  }
}

export async function activeRules(): Promise<JunkRule[]> {
  try {
    return await db
      .select({ id: commsJunkRules.id, venue: commsJunkRules.venue, sender: commsJunkRules.sender, pattern: commsJunkRules.pattern })
      .from(commsJunkRules)
      .where(eq(commsJunkRules.status, "on"));
  } catch {
    return [];
  }
}

export async function recordHit(ruleId: string, h: { messageId?: string; caseId?: string; subject: string | null }): Promise<void> {
  await db.insert(commsJunkHits).values({ ruleId, messageId: h.messageId ?? null, caseId: h.caseId ?? null, subject: h.subject }).onConflictDoNothing();
}

export type MarkResult = { marked: number; /** Filters now on because of this. */ filters: number };

export async function markJunk(ids: string[], who: string): Promise<MarkResult> {
  const clean = [...new Set(ids.filter((x) => UUID.test(x)))].slice(0, 200);
  if (!clean.length) return { marked: 0, filters: 0 };
  const cases = rowsOf<{ id: string; venue: string; kind: string; title: string | null; from_address: string | null; subject: string | null; body: string | null }>(
    await db.execute(sql`
      SELECT c.id, c.venue, c.kind, c.title, e.from_address, e.subject,
             (SELECT left(m.body, 1500) FROM comms_messages m WHERE m.case_id = c.id AND m.direction = 'in' ORDER BY m.sent_at DESC NULLS LAST LIMIT 1) AS body
      FROM comms_cases c
      LEFT JOIN LATERAL (
        SELECT em.from_address, em.subject FROM comms_email_log l JOIN email_messages em ON em.id = l.message_id
        WHERE l.case_id = c.id ORDER BY l.at DESC NULLS LAST LIMIT 1
      ) e ON true
      WHERE c.id IN (${sql.join(clean.map((x) => sql`${x}::uuid`), sql`, `)})
    `)
  ).filter((c) => JUNK_KINDS.has(c.kind));

  const filters = new Set<string>();
  const now = new Date();
  for (const c of cases) {
    const subject = c.subject ?? c.title;
    const sender = (c.from_address ?? "").trim().toLowerCase();
    let ruleId: string | null = null;
    // Only plain notices make a filter, and never one with a deadline, money
    // or a buyer's words in it: those are filed and kept as samples.
    if (FILTER_KINDS.has(c.kind) && !isProtected(subject)) {
      const pattern = patternFrom(subject);
      if (!patternProblem(pattern)) {
        const [rule] = await db
          .insert(commsJunkRules)
          .values({ venue: c.venue, sender, pattern, status: "on", origin: "todd", createdBy: who })
          .onConflictDoUpdate({ target: [commsJunkRules.venue, commsJunkRules.sender, commsJunkRules.pattern], set: { status: "on", updatedAt: now } })
          .returning({ id: commsJunkRules.id });
        ruleId = rule?.id ?? null;
        if (ruleId) filters.add(ruleId);
      }
    }
    await db
      .insert(commsJunkSamples)
      .values({ caseId: c.id, venue: c.venue, kind: c.kind, sender, subject, excerpt: c.body, ruleId, markedBy: who })
      .onConflictDoUpdate({ target: commsJunkSamples.caseId, set: { ruleId, markedBy: who, createdAt: now, reviewedAt: null, reviewNote: null } });
  }
  if (cases.length) {
    await db
      .update(commsCases)
      .set({ state: "resolved", resolvedAt: now, updatedBy: who, updatedAt: now })
      .where(inArray(commsCases.id, cases.map((c) => c.id)));
  }
  return { marked: cases.length, filters: filters.size };
}

export type CaseJunk = { /** Todd marked it himself, rather than a filter catching it. */ marked: boolean; ruleId: string | null; pattern: string | null; ruleOn: boolean };

export async function junkForCase(caseId: string): Promise<CaseJunk | null> {
  try {
    const [r] = rowsOf<{ marked: boolean; rule_id: string | null; pattern: string | null; status: string | null }>(
      await db.execute(sql`
        SELECT x.marked, r.id AS rule_id, r.pattern, r.status
        FROM (
          SELECT true AS marked, rule_id FROM comms_junk_samples WHERE case_id = ${caseId}
          UNION ALL
          SELECT false, rule_id FROM comms_junk_hits WHERE case_id = ${caseId}
        ) x LEFT JOIN comms_junk_rules r ON r.id = x.rule_id
        ORDER BY x.marked DESC LIMIT 1
      `)
    );
    return r ? { marked: !!r.marked, ruleId: r.rule_id, pattern: r.pattern, ruleOn: r.status === "on" } : null;
  } catch {
    return null;
  }
}

/** Undo: the case goes back to Needs reply and the filter behind it goes off. */
export async function unmarkJunk(caseId: string, who: string): Promise<boolean> {
  const j = await junkForCase(caseId);
  if (!j) return false;
  if (j.ruleId && j.ruleOn) await setRule(j.ruleId, "off", who);
  await db.delete(commsJunkSamples).where(eq(commsJunkSamples.caseId, caseId));
  await db.delete(commsJunkHits).where(eq(commsJunkHits.caseId, caseId));
  await db.update(commsCases).set({ state: "needs_reply", resolvedAt: null, updatedBy: who, updatedAt: new Date() }).where(eq(commsCases.id, caseId));
  return true;
}

/**
 * Turn a filter on or off, or dismiss a suggestion. Off also puts back what
 * it caught lately: cases return to Needs reply, and filtered emails are read
 * again on the next sync as if they had just come in.
 */
export async function setRule(id: string, status: "on" | "off" | "dismissed", who: string): Promise<{ ok: boolean; putBack: number }> {
  if (!UUID.test(id)) return { ok: false, putBack: 0 };
  const now = new Date();
  const [r] = await db.update(commsJunkRules).set({ status, updatedAt: now }).where(eq(commsJunkRules.id, id)).returning({ id: commsJunkRules.id });
  if (!r) return { ok: false, putBack: 0 };
  if (status !== "off") return { ok: true, putBack: 0 };
  const recent = await db
    .select({ id: commsJunkHits.id, messageId: commsJunkHits.messageId, caseId: commsJunkHits.caseId })
    .from(commsJunkHits)
    .where(and(eq(commsJunkHits.ruleId, id), sql`${commsJunkHits.at} > now() - make_interval(days => ${PUT_BACK_DAYS})`));
  const cases = recent.map((h) => h.caseId).filter((x): x is string => !!x);
  const mails = recent.map((h) => h.messageId).filter((x): x is string => !!x);
  if (cases.length) await db.update(commsCases).set({ state: "needs_reply", resolvedAt: null, updatedBy: null, updatedAt: now }).where(and(inArray(commsCases.id, cases), eq(commsCases.updatedBy, "routine notice")));
  if (mails.length) await db.execute(sql`DELETE FROM comms_email_log WHERE kind = 'junk' AND message_id IN (${sql.join(mails.map((x) => sql`${x}::uuid`), sql`, `)})`);
  if (recent.length) await db.delete(commsJunkHits).where(inArray(commsJunkHits.id, recent.map((h) => h.id)));
  return { ok: true, putBack: recent.length };
}

export async function suggestedCount(): Promise<number> {
  try {
    return Number(rowsOf<{ n: number }>(await db.execute(sql`SELECT count(*)::int AS n FROM comms_junk_rules WHERE status = 'suggested'`))[0]?.n ?? 0);
  } catch {
    return 0;
  }
}

type PastNotice = { venue: string; sender: string | null; subject: string | null; at: string | null; junk: boolean };

/** Notices from the last 90 days that reached the inbox (not buyers, not offers). */
async function pastNotices(): Promise<PastNotice[]> {
  const rows = rowsOf<{ venue: string; kind: string; sender: string | null; subject: string | null; body: string | null; at: unknown; junk: boolean }>(
    await db.execute(sql`
      SELECT c.venue, c.kind, em.from_address AS sender, coalesce(em.subject, c.title) AS subject, left(em.text_body, 4000) AS body,
             coalesce(l.at, c.last_message_at) AS at,
             (EXISTS (SELECT 1 FROM comms_junk_samples s WHERE s.case_id = c.id) OR EXISTS (SELECT 1 FROM comms_junk_hits h WHERE h.case_id = c.id)) AS junk
      FROM comms_cases c
      LEFT JOIN comms_email_log l ON l.case_id = c.id
      LEFT JOIN email_messages em ON em.id = l.message_id
      WHERE c.kind IN ('other', 'ebay_notice') AND coalesce(l.at, c.last_message_at) > now() - interval '90 days'
      ORDER BY 6 DESC LIMIT 2000
    `)
  );
  return rows
    // Leave out what the built-in rules already keep quiet.
    .filter((r) => r.junk || (r.kind === "ebay_notice" ? noticeNeedsAttention(r.subject) : classifyNotification({ from: r.sender, subject: r.subject, text: r.body })?.kind === "unknown"))
    .map((r) => ({ venue: r.venue, sender: r.sender, subject: r.subject, at: iso(r.at), junk: !!r.junk }));
}

const uniq = (list: (string | null)[], max: number) => [...new Set(list.filter((x): x is string => !!x).map((x) => x.trim()))].slice(0, max);

/** What a filter would have caught that Todd let stand. */
function wouldCatch(rule: JunkRule, past: PastNotice[]) {
  const hit = past.filter((n) => findRule([rule], n));
  return { total: hit.length, notMarked: uniq(hit.filter((n) => !n.junk).map((n) => n.subject), 12) };
}

export async function junkReview(limit: number) {
  if (!(await junkReady())) throw new Error(NOT_READY);
  const [samples, rules, past] = await Promise.all([
    db.execute(sql`
      SELECT s.id, s.venue, s.kind, s.sender, s.subject, s.excerpt, s.created_at, r.pattern
      FROM comms_junk_samples s LEFT JOIN comms_junk_rules r ON r.id = s.rule_id
      WHERE s.reviewed_at IS NULL ORDER BY s.created_at DESC LIMIT ${limit}
    `),
    db.select().from(commsJunkRules),
    pastNotices(),
  ]);
  return {
    samples: rowsOf<Record<string, unknown>>(samples).map((s) => ({
      sample_id: s.id,
      venue: s.venue,
      kind: s.kind,
      sender: s.sender || null,
      subject: s.subject,
      text: String(s.excerpt ?? "").slice(0, 700),
      marked_at: iso(s.created_at),
      filter_from_this: s.pattern ?? null,
      can_be_filtered: FILTER_KINDS.has(String(s.kind)) && !isProtected(s.subject as string | null),
    })),
    filters: rules.map((r) => ({ venue: r.venue, sender: r.sender || null, pattern: r.pattern, status: r.status, from: r.origin })),
    // Todd saw these and didn't call them junk; a new filter should leave them be.
    not_marked_as_junk: uniq(past.filter((n) => !n.junk).map((n) => (n.subject ? `${n.venue}: ${n.subject.trim()}` : null)), 80),
    adminUrl: "https://www.foundinalabama.com/admin/inbox/junk",
  };
}

export async function suggestRule(o: { venue: string; pattern: string; sender: string | null; reason: string; who: string }) {
  if (!(await junkReady())) throw new Error(NOT_READY);
  const pattern = tidyPattern(o.pattern);
  const problem = patternProblem(pattern);
  if (problem) throw new Error(problem);
  if (!o.reason) throw new Error("Give a reason Todd can read.");
  const sender = (o.sender ?? "").trim().toLowerCase();
  if (o.venue === "ebay" && sender) throw new Error("eBay notices have no sender address; leave sender out.");
  const samples = await db.select({ subject: commsJunkSamples.subject, sender: commsJunkSamples.sender }).from(commsJunkSamples).where(eq(commsJunkSamples.venue, o.venue));
  if (!samples.some((s) => (!sender || s.sender === sender) && matches(pattern, s.subject))) throw new Error("That pattern matches none of the notices Todd marked as junk. It has to cover the whole subject line.");
  const [existing] = await db.select().from(commsJunkRules).where(and(eq(commsJunkRules.venue, o.venue), eq(commsJunkRules.sender, sender), eq(commsJunkRules.pattern, pattern))).limit(1);
  if (existing && existing.status !== "suggested") return { saved: false, note: `This filter already exists and is ${existing.status}. Todd decides on it at /admin/inbox/junk.` };
  const [r] = await db
    .insert(commsJunkRules)
    .values({ venue: o.venue, sender, pattern, status: "suggested", origin: "claude", reason: o.reason, createdBy: o.who })
    .onConflictDoUpdate({ target: [commsJunkRules.venue, commsJunkRules.sender, commsJunkRules.pattern], set: { reason: o.reason, updatedAt: new Date() }, setWhere: eq(commsJunkRules.status, "suggested") })
    .returning({ id: commsJunkRules.id });
  const c = wouldCatch({ id: r?.id ?? "", venue: o.venue, sender, pattern }, await pastNotices());
  return { saved: !!r, pattern, status: "suggested", caught_in_last_90_days: c.total, of_those_not_marked_as_junk: c.notMarked, next: "Todd turns it on at https://www.foundinalabama.com/admin/inbox/junk" };
}

export async function markReviewed(ids: string[], note: string | null): Promise<number> {
  if (!(await junkReady())) throw new Error(NOT_READY);
  const rows = await db.update(commsJunkSamples).set({ reviewedAt: new Date(), reviewNote: note }).where(inArray(commsJunkSamples.id, ids)).returning({ id: commsJunkSamples.id });
  return rows.length;
}

export type RuleView = { id: string; venue: string; sender: string; pattern: string; status: string; origin: string; reason: string | null; caught: number; lastCaught: string | null; recent: string[]; /** Suggestions only: past notices it would have caught that Todd didn't mark. */ alsoCatches: string[]; pastTotal: number };

export async function listRules(): Promise<{ rules: RuleView[]; unreviewed: number }> {
  const [rows, un] = await Promise.all([
    db.execute(sql`
      SELECT r.*, count(h.id)::int AS caught, max(h.at) AS last_caught,
             coalesce((array_agg(h.subject ORDER BY h.at DESC) FILTER (WHERE h.subject IS NOT NULL))[1:5], '{}') AS recent
      FROM comms_junk_rules r LEFT JOIN comms_junk_hits h ON h.rule_id = r.id
      WHERE r.status <> 'dismissed'
      GROUP BY r.id ORDER BY (r.status = 'suggested') DESC, (r.status = 'on') DESC, max(h.at) DESC NULLS LAST, r.created_at DESC
    `),
    db.execute(sql`SELECT count(*)::int AS n FROM comms_junk_samples WHERE reviewed_at IS NULL`),
  ]);
  const list = rowsOf<Record<string, unknown>>(rows);
  const past = list.some((r) => r.status === "suggested") ? await pastNotices() : [];
  return {
    unreviewed: Number(rowsOf<{ n: number }>(un)[0]?.n ?? 0),
    rules: list.map((r) => {
      const rule = { id: String(r.id), venue: String(r.venue), sender: String(r.sender ?? ""), pattern: String(r.pattern) };
      const w = r.status === "suggested" ? wouldCatch(rule, past) : { total: 0, notMarked: [] };
      return {
        ...rule,
        status: String(r.status),
        origin: String(r.origin),
        reason: (r.reason as string) ?? null,
        caught: Number(r.caught ?? 0),
        lastCaught: iso(r.last_caught),
        recent: uniq((r.recent as string[]) ?? [], 5),
        alsoCatches: w.notMarked,
        pastTotal: w.total,
      };
    }),
  };
}
