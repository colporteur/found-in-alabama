// Turn forwarded marketplace notification emails into inbox cases (COMMS-2).
// Reads email_messages (the site inbox the Gmail filter forwards into);
// writes comms_cases / comms_messages / comms_email_log only. Every email is
// looked at once: the ones that need Todd open or update a case, the rest
// go to the Activity feed. Nothing is sent anywhere and no email is changed.

import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { commsCases, commsEmailLog, commsMessages } from "@/db/schema";
import { htmlToText } from "@/lib/sales/parse";
import { classifyNotification } from "./classify";
import { bodyFor, caseKindFor, dueAtFor, openUrlFrom, threadKey } from "./email-core";
import { noticeNeedsAttention, previewOf } from "./ebay-core";
import { recomputeCase } from "./sync";
import { isReadVenue } from "./ext-core";
import { activeRules, recordHit } from "./junk";
import { findRule } from "./junk-core";

/** eBay is read through its API, so its mail is left out here. */
const SENDER_PATTERNS = ["%mercari.com", "%poshmark.com", "%depop.com", "%hippostcard.com", "%whatnot.com"];

/** Older than this when first seen → filed as Resolved. */
const STALE_MS = 3 * 86400_000;

export type EmailIngestResult = { scanned: number; cases: number; activity: number; skipped: number; expired: number; /** Filtered on arrival, or open and resolved because today's rules call it junk. */ junk: number; errors: string[] };

type Row = { id: string; from_address: string | null; subject: string | null; text_body: string | null; html_body: string | null; at: Date | string | null };
const asDate = (v: Date | string | null): Date => (v == null ? new Date() : v instanceof Date ? v : new Date(`${String(v).replace(" ", "T")}Z`));

export async function ingestCommsEmails(limit = 150): Promise<EmailIngestResult> {
  const out: EmailIngestResult = { scanned: 0, cases: 0, activity: 0, skipped: 0, expired: 0, junk: 0, errors: [] };
  const senders = sql.join(SENDER_PATTERNS.map((p) => sql`lower(m.from_address) LIKE ${p}`), sql` OR `);
  const res = (await db.execute(sql`
    SELECT m.id, m.from_address, m.subject, m.text_body, m.html_body, COALESCE(m.sent_at, m.received_at) AS at
    FROM email_messages m
    WHERE (${senders})
      AND NOT EXISTS (SELECT 1 FROM comms_email_log l WHERE l.message_id = m.id)
    ORDER BY m.received_at
    LIMIT ${limit}
  `)) as unknown as { rows?: Row[] };

  const rules = await activeRules();

  for (const m of res.rows ?? []) {
    out.scanned++;
    try {
      const text = m.text_body?.trim() ? m.text_body : m.html_body ? htmlToText(m.html_body) : "";
      const c = classifyNotification({ from: m.from_address, subject: m.subject, text });
      const at = asDate(m.at);
      if (!c) {
        out.skipped++;
        await db.insert(commsEmailLog).values({ messageId: m.id, venue: "other", kind: "unknown", at }).onConflictDoNothing();
        continue;
      }
      // Todd's junk filters. Only notices the rules above couldn't place:
      // a buyer's message, an offer or a warning is never filtered.
      const junkRule = c.kind === "unknown" ? findRule(rules, { venue: c.venue, sender: m.from_address, subject: m.subject }) : null;
      if (junkRule) {
        await recordHit(junkRule.id, { messageId: m.id, subject: m.subject });
        await db.insert(commsEmailLog).values({ messageId: m.id, venue: c.venue, kind: "junk", attention: false, title: c.title ?? m.subject, at }).onConflictDoNothing();
        out.activity++;
        out.junk++;
        continue;
      }
      let caseId: string | null = null;
      const key = threadKey(c, m.id);

      if (c.attention) {
        // The extension already follows this buyer's conversation on the venue
        // (COMMS-4): the email joins that case and asks for a fresh read.
        let followed: string | null = null;
        if ((c.kind === "message" || c.kind === "comment") && isReadVenue(c.venue) && c.username) {
          const hit = (await db.execute(sql`
            SELECT id FROM comms_cases
            WHERE venue = ${c.venue} AND venue_thread_id ~ '^(dm|pm)[|]' AND lower(buyer_username) = lower(${c.username})
            ORDER BY last_message_at DESC NULLS LAST LIMIT 1
          `)) as unknown as { rows?: { id: string }[] };
          followed = hit.rows?.[0]?.id ?? null;
          if (followed) await db.update(commsCases).set({ extSig: null }).where(eq(commsCases.id, followed));
        }
        const [made] = followed ? [{ id: followed }] : await db
          .insert(commsCases)
          .values({
            venue: c.venue,
            kind: caseKindFor(c),
            venueThreadId: key,
            buyerUsername: c.username,
            title: c.title ?? m.subject,
            refType: c.refType,
            refId: c.refId,
            createdAt: at,
          })
          .onConflictDoNothing()
          .returning({ id: commsCases.id });
        caseId = made?.id ?? (await db.select({ id: commsCases.id }).from(commsCases).where(and(eq(commsCases.venue, c.venue), eq(commsCases.venueThreadId, key))).limit(1))[0]?.id ?? null;
        if (caseId) {
          const body = bodyFor(c, { subject: m.subject, text, html: m.html_body });
          await db
            .insert(commsMessages)
            .values({ caseId, source: "email", direction: "in", venueMessageId: `email:${m.id}`, sender: c.username ?? c.venue, subject: m.subject, body, sentAt: at })
            .onConflictDoNothing();
          const openUrl = openUrlFrom(c.venue, m.html_body);
          const due = dueAtFor(c, at);
          await db
            .update(commsCases)
            .set({
              ...(openUrl && !followed ? { openUrl } : {}),
              ...(due ? { dueAt: due } : {}),
              ...(c.username ? { buyerUsername: c.username } : {}),
              ...(c.title && !followed ? { title: c.title } : {}),
              preview: previewOf(body),
            })
            .where(eq(commsCases.id, caseId));
          await recomputeCase(caseId);
          // Mail from before the hub existed is history, not a to-do.
          if (Date.now() - at.getTime() > STALE_MS) {
            await db.update(commsCases).set({ state: "resolved", resolvedAt: new Date(), updatedBy: "older mail" }).where(and(eq(commsCases.id, caseId), eq(commsCases.state, "needs_reply")));
          }
          out.cases++;
        }
      } else {
        out.activity++;
        // A reminder or an ending touches the open offer it belongs to.
        if (c.kind === "offer_reminder" || c.kind === "offer_ended") {
          const [existing] = await db.select({ id: commsCases.id }).from(commsCases).where(and(eq(commsCases.venue, c.venue), eq(commsCases.venueThreadId, key))).limit(1);
          if (existing) {
            caseId = existing.id;
            const due = dueAtFor(c, at);
            if (c.kind === "offer_reminder" && due) await db.update(commsCases).set({ dueAt: due }).where(eq(commsCases.id, existing.id));
            if (c.kind === "offer_ended") await db.update(commsCases).set({ state: "resolved", resolvedAt: new Date(), updatedBy: "offer ended" }).where(eq(commsCases.id, existing.id));
          }
        }
      }

      await db
        .insert(commsEmailLog)
        .values({ messageId: m.id, venue: c.venue, kind: c.kind, attention: c.attention, username: c.username, title: c.title ?? m.subject, amount: c.amount == null ? null : String(c.amount), caseId, at })
        .onConflictDoNothing();
    } catch (err) {
      out.errors.push(`email ${m.id}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  try {
    out.junk += await resolveJunkCases();
  } catch (err) {
    out.errors.push(`junk: ${err instanceof Error ? err.message : String(err)}`);
  }

  // An offer nobody answered in time is no longer waiting on Todd.
  const now = new Date();
  const lapsed = await db
    .update(commsCases)
    .set({ state: "resolved", resolvedAt: now, updatedBy: "offer expired", updatedAt: now })
    .where(and(eq(commsCases.kind, "offer"), eq(commsCases.state, "needs_reply"), sql`${commsCases.dueAt} IS NOT NULL AND ${commsCases.dueAt} < now()`))
    .returning({ id: commsCases.id });
  out.expired += lapsed.length;
  return out;
}

/**
 * Resolve cases that are open only because the rules didn't yet know their
 * wording. Runs every sync, so a new rule also clears what is already in the
 * queue. Reads the stored email (or eBay notice title) again with today's
 * rules. Never touches a buyer's conversation or offer, nor a case someone
 * has moved by hand (updated_by is set) — moving one back keeps it back.
 */
export async function resolveJunkCases(): Promise<number> {
  const res = (await db.execute(sql`
    SELECT c.id, c.kind, c.title, m.from_address, m.subject, m.text_body, m.html_body
    FROM comms_cases c
    LEFT JOIN comms_email_log l ON l.case_id = c.id
    LEFT JOIN email_messages m ON m.id = l.message_id
    WHERE c.state = 'needs_reply' AND c.updated_by IS NULL AND c.kind IN ('other', 'ebay_notice')
    LIMIT 500
  `)) as unknown as { rows?: { id: string; kind: string; title: string | null; from_address: string | null; subject: string | null; text_body: string | null; html_body: string | null }[] };
  // Every email on a case has to be junk, not just one of them.
  const junk = new Map<string, boolean>();
  // The junk filter (Todd's Junk button) that caught a case, when one did.
  const rules = await activeRules();
  const caught = new Map<string, { ruleId: string; subject: string | null }>();
  for (const r of res.rows ?? []) {
    let isJunk: boolean;
    if (r.kind === "ebay_notice") {
      isJunk = !noticeNeedsAttention(r.title);
      const rule = isJunk ? null : findRule(rules, { venue: "ebay", sender: null, subject: r.title });
      if (rule) {
        caught.set(r.id, { ruleId: rule.id, subject: r.title });
        isJunk = true;
      }
    } else {
      const text = r.text_body?.trim() ? r.text_body : r.html_body ? htmlToText(r.html_body) : "";
      const c = classifyNotification({ from: r.from_address, subject: r.subject, text });
      isJunk = !!c && !c.attention;
      const rule = c?.kind === "unknown" ? findRule(rules, { venue: c.venue, sender: r.from_address, subject: r.subject }) : null;
      if (rule) {
        caught.set(r.id, { ruleId: rule.id, subject: r.subject });
        isJunk = true;
      }
    }
    junk.set(r.id, (junk.get(r.id) ?? true) && isJunk);
  }
  const ids = [...junk].filter(([, j]) => j).map(([id]) => id);
  if (!ids.length) return 0;
  const now = new Date();
  const done = await db
    .update(commsCases)
    .set({ state: "resolved", resolvedAt: now, updatedBy: "routine notice", updatedAt: now })
    .where(and(inArray(commsCases.id, ids), eq(commsCases.state, "needs_reply"), isNull(commsCases.updatedBy)))
    .returning({ id: commsCases.id });
  for (const { id } of done) {
    const hit = caught.get(id);
    if (hit) await recordHit(hit.ruleId, { caseId: id, subject: hit.subject });
  }
  return done.length;
}

export type ActivityRow = { id: string; venue: string; kind: string; username: string | null; title: string | null; amount: string | null; at: string | null };

export async function listActivity(limit = 200): Promise<ActivityRow[]> {
  const res = (await db.execute(sql`
    SELECT message_id, venue, kind, username, title, amount, at
    FROM comms_email_log
    WHERE attention = false AND venue <> 'other' AND kind NOT IN ('marketing', 'sale')
    ORDER BY at DESC NULLS LAST
    LIMIT ${limit}
  `)) as unknown as { rows?: Record<string, unknown>[] };
  return (res.rows ?? []).map((r) => ({
    id: String(r.message_id),
    venue: String(r.venue),
    kind: String(r.kind),
    username: (r.username as string) ?? null,
    title: (r.title as string) ?? null,
    amount: r.amount == null ? null : String(r.amount),
    at: r.at == null ? null : r.at instanceof Date ? r.at.toISOString() : `${String(r.at).replace(" ", "T")}Z`,
  }));
}
