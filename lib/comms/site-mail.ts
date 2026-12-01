// Mail written to the shops' own addresses becomes inbox cases (COMMS-6e).
// Reads email_messages (what the site inbox stores); writes comms_cases,
// comms_messages and comms_email_log only. Every email is looked at once.
// Nothing is sent and no email is changed.
//
// Only addresses the site keeps a copy of can be read: in /admin/mail an
// address set to "forward" goes straight to Gmail and never reaches here.

import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { commsCases, commsEmailLog, commsMessages } from "@/db/schema";
import { htmlToText } from "@/lib/sales/parse";
import { previewOf } from "./ebay-core";
import { recomputeCase } from "./sync";
import { buyCaseForSender } from "@/lib/buying/offers";
import { HANDLED_ELSEWHERE, headersOf, mailBody, mailThreadKey, replyLink, senderKind, siteVenue } from "./site-mail-core";

/** Older than this when first seen → filed as Resolved. */
const STALE_MS = 3 * 86400_000;

export type SiteMailResult = { scanned: number; cases: number; automated: number; own: number; errors: string[] };

type Row = { id: string; to_address: string; from_address: string | null; from_name: string | null; reply_to: string | null; subject: string | null; text_body: string | null; html_body: string | null; head: string | null; at: Date | string | null };
const asDate = (v: Date | string | null): Date => (v == null ? new Date() : v instanceof Date ? v : new Date(`${String(v).replace(" ", "T")}Z`));

/** Todd's own addresses: the shops' addresses, where they forward to, and the admin address. */
async function ownAddresses(): Promise<Set<string>> {
  const res = (await db.execute(sql`SELECT address, forward_to FROM email_addresses`)) as unknown as { rows?: { address: string | null; forward_to: string | null }[] };
  const own = new Set<string>();
  for (const r of res.rows ?? []) for (const a of [r.address, r.forward_to]) if (a) own.add(a.trim().toLowerCase());
  for (const a of [process.env.ADMIN_EMAIL, process.env.SHIP_EMAIL_REPLY_TO]) if (a) own.add(a.trim().toLowerCase());
  return own;
}

export async function ingestSiteMail(limit = 60): Promise<SiteMailResult> {
  const out: SiteMailResult = { scanned: 0, cases: 0, automated: 0, own: 0, errors: [] };
  const elsewhere = sql.join(HANDLED_ELSEWHERE.map((p) => sql`lower(COALESCE(m.from_address, '')) LIKE ${p}`), sql` OR `);
  // Only the front of the raw message is needed, for its headers.
  const res = (await db.execute(sql`
    SELECT m.id, m.to_address, m.from_address, m.from_name, m.reply_to, m.subject, m.text_body, m.html_body, left(m.raw_base64, 24000) AS head, COALESCE(m.sent_at, m.received_at) AS at
    FROM email_messages m
    WHERE NOT (${elsewhere})
      AND NOT EXISTS (SELECT 1 FROM comms_email_log l WHERE l.message_id = m.id)
    ORDER BY m.received_at
    LIMIT ${limit}
  `)) as unknown as { rows?: Row[] };
  const rows = res.rows ?? [];
  if (!rows.length) return out;
  const own = await ownAddresses();

  for (const m of rows) {
    out.scanned++;
    try {
      const at = asDate(m.at);
      const venue = siteVenue(m.to_address);
      const kind = senderKind({ from: m.from_address, headers: headersOf(m.head), own });
      if (kind !== "person" || !m.from_address) {
        if (kind === "own") out.own++;
        else out.automated++;
        await db.insert(commsEmailLog).values({ messageId: m.id, venue: "other", kind: "unknown", title: m.subject, at }).onConflictDoNothing();
        continue;
      }
      const from = m.from_address.trim().toLowerCase();
      // They may ask for the answer somewhere else.
      const answerTo = (m.reply_to ?? "").includes("@") ? m.reply_to!.trim().toLowerCase() : from;
      const key = mailThreadKey(m.to_address, from);
      const body = mailBody(m.text_body?.trim() ? m.text_body : m.html_body ? htmlToText(m.html_body) : "") || "(no text in this email)";
      // Mail written straight to a buying@ address is filed with the We buy
      // submissions (kind buy_offer) so it shows under the same filter.
      // A seller answering about something they offered through the We buy
      // form (WE-BUY-1) joins that submission's thread, whichever of the
      // shop's addresses they wrote to. Its title stays the submission's.
      const buyCaseId = await buyCaseForSender(venue, from).catch(() => null);
      let caseId: string | null = buyCaseId;
      if (!caseId) {
        const [made] = await db
          .insert(commsCases)
          .values({ venue, kind: /^buying@/i.test(m.to_address.trim()) ? "buy_offer" : "message", venueThreadId: key, buyerUsername: from, title: m.subject, createdAt: at })
          .onConflictDoNothing()
          .returning({ id: commsCases.id });
        caseId = made?.id ?? (await db.select({ id: commsCases.id }).from(commsCases).where(and(eq(commsCases.venue, venue), eq(commsCases.venueThreadId, key))).limit(1))[0]?.id ?? null;
      }
      if (!caseId) throw new Error("could not open a case");
      await db
        .insert(commsMessages)
        .values({ caseId, source: "email", direction: "in", venueMessageId: `email:${m.id}`, sender: m.from_name?.trim() || from, subject: m.subject, body, sentAt: at })
        .onConflictDoNothing();
      if (buyCaseId) await db.update(commsCases).set({ preview: previewOf(body) }).where(eq(commsCases.id, caseId));
      else await db.update(commsCases).set({ title: m.subject ?? undefined, openUrl: replyLink(answerTo, m.subject), preview: previewOf(body) }).where(eq(commsCases.id, caseId));
      await recomputeCase(caseId);
      // Mail from before this existed is history, not a to-do.
      if (Date.now() - at.getTime() > STALE_MS) {
        await db.update(commsCases).set({ state: "resolved", resolvedAt: new Date(), updatedBy: "older mail" }).where(and(eq(commsCases.id, caseId), eq(commsCases.state, "needs_reply")));
      }
      await db.insert(commsEmailLog).values({ messageId: m.id, venue, kind: "message", attention: true, username: from, title: m.subject, caseId, at }).onConflictDoNothing();
      out.cases++;
    } catch (err) {
      out.errors.push(`site mail ${m.id}: ${err instanceof Error ? err.message.slice(0, 160) : String(err)}`);
      if (out.errors.length >= 3) break;
    }
  }
  return out;
}
