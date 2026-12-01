// The Standard Envelope note (Phase COMMS-6d): find eBay packages that just
// went by Standard Envelope and, by Todd's setting, queue or send his note to
// the buyer through eBay's Message API. Off until he turns it on.
// Raw SQL against its own table, so nothing else changes shape and every
// reader is quiet until migration 0066 has run.

import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { appSettings } from "@/db/schema";
import { sellApi } from "@/lib/ebay/sell-api";
import { hasGrantedScope, MESSAGE_SCOPE } from "@/lib/ebay/oauth";
import { cleanNoteSettings, fillNote, noteProblem, planNotes, type NoteOrder, type NoteSettings } from "./ship-note-core";

type R = Record<string, unknown>;
const rows = async (q: ReturnType<typeof sql>) => ((await db.execute(q)) as unknown as { rows?: R[] }).rows ?? [];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const date = (v: unknown): Date | null => {
  if (v == null) return null;
  const d = v instanceof Date ? v : new Date(String(v).replace(" ", "T") + (/[zZ]|[+-]\d\d(:?\d\d)?$/.test(String(v)) ? "" : "Z"));
  return Number.isNaN(d.getTime()) ? null : d;
};
const str = (v: unknown) => (v == null || v === "" ? null : String(v));

const SETTINGS_KEY = "commsShipNote";
/** Most notes sent in one go, by the schedule or by "Send all". */
export const MAX_SENDS = 10;

export async function getNoteSettings(): Promise<NoteSettings> {
  const [row] = await db.select().from(appSettings).where(eq(appSettings.key, SETTINGS_KEY)).limit(1);
  return cleanNoteSettings(row?.value);
}

export async function saveNoteSettings(raw: unknown): Promise<{ ok: true; settings: NoteSettings } | { ok: false; error: string }> {
  const prev = await getNoteSettings();
  const value = cleanNoteSettings(raw, prev);
  // Checked as it would go out, with an item's name in place.
  const problem = noteProblem(fillNote(value.text, { title: "Example item" }));
  if (problem && value.mode !== "off") return { ok: false, error: problem };
  await db.insert(appSettings).values({ key: SETTINGS_KEY, value, updatedAt: new Date() }).onConflictDoUpdate({ target: appSettings.key, set: { value, updatedAt: new Date() } });
  return { ok: true, settings: value };
}

export type SendResult = { ok: true } | { ok: false; error: string };

/**
 * Send one queued note. Claimed before eBay hears anything, so it can't go
 * twice; a send that was cut off is left "unconfirmed" for Todd, never retried.
 */
export async function sendNote(id: string, who: string): Promise<SendResult> {
  if (!UUID.test(id)) return { ok: false, error: "Note not found." };
  const [n] = await rows(sql`UPDATE comms_ship_notes SET status = 'sending', updated_at = now() WHERE id = ${id}::uuid AND status IN ('ready', 'failed') RETURNING buyer_username, ebay_item_id, body`);
  if (!n) return { ok: false, error: "That note isn't waiting to be sent." };
  const fail = async (error: string): Promise<SendResult> => {
    await db.execute(sql`UPDATE comms_ship_notes SET status = 'failed', reason = ${error.slice(0, 300)}, updated_at = now() WHERE id = ${id}::uuid`);
    return { ok: false, error };
  };
  const body = String(n.body ?? "").trim();
  const problem = noteProblem(body);
  if (problem) return fail(problem);
  if (!n.buyer_username || !n.ebay_item_id) return fail("The buyer or the item is missing.");
  if (!(await hasGrantedScope(MESSAGE_SCOPE))) return fail("eBay hasn't granted messaging yet — reconnect eBay first.");
  let sent: { messageId?: string } | null;
  try {
    sent = await sellApi<{ messageId?: string }>("/commerce/message/v1/send_message", {
      method: "POST",
      body: { otherPartyUsername: String(n.buyer_username), messageText: body, reference: { referenceId: String(n.ebay_item_id), referenceType: "LISTING" } },
    });
  } catch (err) {
    const detail = err && typeof err === "object" && "body" in err ? String((err as { body?: unknown }).body ?? "").slice(0, 200) : "";
    return fail(`eBay refused the note: ${err instanceof Error ? err.message.slice(0, 160) : "error"}${detail ? ` — ${detail}` : ""}`);
  }
  await db.execute(sql`UPDATE comms_ship_notes SET status = 'sent', reason = NULL, venue_message_id = ${sent?.messageId ?? null}, sent_at = now(), sent_by = ${who}, updated_at = now() WHERE id = ${id}::uuid`);
  return { ok: true };
}

/** Send every note that is waiting, oldest first, up to MAX_SENDS. Stops at the first refusal. */
export async function sendReady(who: string): Promise<{ sent: number; failed: number; left: number; error?: string }> {
  const ready = await rows(sql`SELECT id FROM comms_ship_notes WHERE status = 'ready' ORDER BY created_at ASC LIMIT ${MAX_SENDS + 1}`);
  const out: { sent: number; failed: number; left: number; error?: string } = { sent: 0, failed: 0, left: Math.max(0, ready.length - MAX_SENDS) };
  for (const r of ready.slice(0, MAX_SENDS)) {
    const res = await sendNote(String(r.id), who);
    if (res.ok) out.sent++;
    else {
      out.failed++;
      out.error = res.error;
      break; // the same refusal would meet the rest
    }
  }
  return out;
}

/** Todd decides this buyer doesn't need it; or changes his mind on a skipped or failed one. */
export async function setNoteStatus(id: string, to: "skipped" | "ready"): Promise<boolean> {
  if (!UUID.test(id)) return false;
  const from = to === "skipped" ? sql`('ready', 'failed')` : sql`('skipped', 'failed')`;
  return (await rows(sql`UPDATE comms_ship_notes SET status = ${to}, reason = ${to === "skipped" ? "Skipped by you." : null}, updated_at = now() WHERE id = ${id}::uuid AND status IN ${from} AND body IS NOT NULL RETURNING id`)).length > 0;
}

export type NoteSync = { mode: string; queued: number; sent: number; skipped: number; failed: number; errors: string[]; ready: boolean };

/**
 * Runs inside the 10-minute inbox sync. Finds new Standard Envelope packages
 * (the tracking sync has to have filed their ESUS number first), queues a
 * note for each buyer, and in "auto" sends them.
 */
export async function syncShipNotes(now = new Date()): Promise<NoteSync> {
  const s = await getNoteSettings();
  const out: NoteSync = { mode: s.mode, queued: 0, sent: 0, skipped: 0, failed: 0, errors: [], ready: true };
  try {
    // A send that never finished (the run was cut off): not known to have gone out.
    await db.execute(sql`UPDATE comms_ship_notes SET status = 'unconfirmed', reason = 'Sending was interrupted before eBay answered. Check the buyer''s messages on eBay before sending again.', updated_at = now() WHERE status = 'sending' AND updated_at < now() - interval '5 minutes'`);
  } catch {
    out.ready = false; // migration 0066 not run yet
    return out;
  }
  // A sent note shows up as a conversation on the next message sync. It needs
  // nothing from Todd, so it goes straight to Resolved; a reply reopens it.
  try {
    await db.execute(sql`
      UPDATE comms_ship_notes n SET case_id = c.id, updated_at = now()
      FROM comms_cases c
      WHERE n.status = 'sent' AND n.case_id IS NULL AND n.sent_at > now() - interval '3 days'
        AND c.venue = 'ebay' AND c.kind = 'message' AND lower(c.buyer_username) = lower(n.buyer_username) AND c.ref_id = n.ebay_item_id`);
    await db.execute(sql`
      UPDATE comms_cases c SET state = 'resolved', resolved_at = now(), updated_at = now(), updated_by = 'envelope note'
      FROM comms_ship_notes n
      WHERE n.case_id = c.id AND n.sent_at > now() - interval '3 days' AND c.state = 'waiting' AND c.last_inbound_at IS NULL`);
  } catch (err) {
    out.errors.push(`notes tidy: ${err instanceof Error ? err.message.slice(0, 120) : "error"}`);
  }
  if (s.mode === "off" || !s.since) return out;

  const found = await rows(sql`
    SELECT o.id, o.buyer_username, o.status, o.shipped_at, o.tracking_number,
           (SELECT l.ebay_item_id FROM ship_order_lines l WHERE l.order_id = o.id AND l.ebay_item_id IS NOT NULL ORDER BY l.price DESC NULLS LAST, l.title LIMIT 1) AS item_id,
           (SELECT l.title FROM ship_order_lines l WHERE l.order_id = o.id AND l.ebay_item_id IS NOT NULL ORDER BY l.price DESC NULLS LAST, l.title LIMIT 1) AS title,
           (SELECT count(*)::int FROM ship_order_lines l WHERE l.order_id = o.id) AS lines,
           EXISTS (SELECT 1 FROM comms_cases c WHERE c.venue = 'ebay' AND c.kind = 'message' AND lower(c.buyer_username) = lower(o.buyer_username) AND c.last_inbound_at > o.sold_at) AS buyer_wrote
    FROM ship_orders o
    WHERE o.venue = 'ebay' AND o.status = 'shipped' AND o.tracking_number ILIKE 'ESUS%'
      AND o.shipped_at > ${new Date(now.getTime() - s.maxAgeDays * 86400_000).toISOString()}::timestamptz
      AND NOT EXISTS (SELECT 1 FROM comms_ship_notes n WHERE n.ship_order_id = o.id)
    ORDER BY o.shipped_at ASC
    LIMIT 60`);
  const orders: NoteOrder[] = found.map((r) => ({ orderId: String(r.id), buyer: str(r.buyer_username), status: String(r.status), shippedAt: date(r.shipped_at), trackingNumber: str(r.tracking_number), itemId: str(r.item_id), title: str(r.title), lines: Math.max(1, Number(r.lines) || 1), buyerWrote: !!r.buyer_wrote }));
  const noted = new Set((await rows(sql`SELECT DISTINCT lower(buyer_username) AS b FROM comms_ship_notes WHERE status IN ('ready', 'sending', 'sent', 'unconfirmed') AND created_at > now() - interval '5 days' AND buyer_username IS NOT NULL`)).map((r) => String(r.b)));
  for (const p of planNotes(orders, s, noted, now)) {
    if ("skip" in p) {
      const o = orders.find((x) => x.orderId === p.orderId);
      await db.execute(sql`INSERT INTO comms_ship_notes (ship_order_id, buyer_username, ebay_item_id, item_title, status, reason) VALUES (${p.orderId}::uuid, ${o?.buyer ?? null}, ${o?.itemId ?? null}, ${o?.title?.slice(0, 200) ?? null}, 'skipped', ${p.skip}) ON CONFLICT (ship_order_id) DO NOTHING`);
      out.skipped++;
    } else {
      const done = await rows(sql`INSERT INTO comms_ship_notes (ship_order_id, buyer_username, ebay_item_id, item_title, body, status) VALUES (${p.orderId}::uuid, ${p.buyer}, ${p.itemId}, ${p.title?.slice(0, 200) ?? null}, ${fillNote(s.text, p)}, 'ready') ON CONFLICT (ship_order_id) DO NOTHING RETURNING id`);
      out.queued += done.length;
    }
  }
  if (s.mode === "auto") {
    const r = await sendReady("auto");
    out.sent = r.sent;
    out.failed = r.failed;
    if (r.error) out.errors.push(`note: ${r.error.slice(0, 160)}`);
  }
  return out;
}

// ── reading ──

export type NoteRow = { id: string; buyer: string | null; itemTitle: string | null; itemId: string | null; body: string | null; status: string; reason: string | null; caseId: string | null; sentAt: string | null; sentBy: string | null; createdAt: string | null };
const toNote = (r: R): NoteRow => ({ id: String(r.id), buyer: str(r.buyer_username), itemTitle: str(r.item_title), itemId: str(r.ebay_item_id), body: str(r.body), status: String(r.status), reason: str(r.reason), caseId: str(r.case_id), sentAt: date(r.sent_at)?.toISOString() ?? null, sentBy: str(r.sent_by), createdAt: date(r.created_at)?.toISOString() ?? null });

export type NotesView = { ready: boolean; waiting: NoteRow[]; recent: NoteRow[]; sent30: number };

export async function listNotes(): Promise<NotesView> {
  try {
    const waiting = (await rows(sql`SELECT * FROM comms_ship_notes WHERE status IN ('ready', 'failed', 'unconfirmed', 'sending') ORDER BY created_at ASC LIMIT 60`)).map(toNote);
    const recent = (await rows(sql`SELECT * FROM comms_ship_notes WHERE status IN ('sent', 'skipped') ORDER BY COALESCE(sent_at, created_at) DESC LIMIT 30`)).map(toNote);
    const [c] = await rows(sql`SELECT count(*)::int AS n FROM comms_ship_notes WHERE status = 'sent' AND sent_at > now() - interval '30 days'`);
    return { ready: true, waiting, recent, sent30: Number(c?.n ?? 0) };
  } catch {
    return { ready: false, waiting: [], recent: [], sent30: 0 }; // not migrated yet
  }
}

/** For the inbox banner: notes waiting on Todd. */
export async function noteCounts(): Promise<{ ready: number; attention: number }> {
  try {
    const [c] = await rows(sql`SELECT count(*) FILTER (WHERE status = 'ready')::int AS ready, count(*) FILTER (WHERE status IN ('failed', 'unconfirmed'))::int AS attention FROM comms_ship_notes`);
    return { ready: Number(c?.ready ?? 0), attention: Number(c?.attention ?? 0) };
  } catch {
    return { ready: 0, attention: 0 };
  }
}
