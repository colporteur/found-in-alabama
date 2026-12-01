// Problems with packages (Phase COMMS-6c): found in what the inbox already
// holds, kept one per package, and counted for /admin/inbox/report.
// Reads only; nothing here messages a buyer or touches a marketplace.
// Raw SQL against its own two tables, so nothing else changes shape and every
// reader is quiet until migration 0065 has run.

import { sql } from "drizzle-orm";
import { db } from "@/db";
import { buildReport, isProblemKind, mergeKind, readMessages, readNotice, type BuyerLine, type Pkg, type Prob, type ProblemKind, type Report } from "./problems-core";

type R = Record<string, unknown>;
const rows = async (q: ReturnType<typeof sql>) => ((await db.execute(q)) as unknown as { rows?: R[] }).rows ?? [];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const date = (v: unknown): Date | null => {
  if (v == null) return null;
  const d = v instanceof Date ? v : new Date(String(v).replace(" ", "T") + (/[zZ]|[+-]\d\d(:?\d\d)?$/.test(String(v)) ? "" : "Z"));
  return Number.isNaN(d.getTime()) ? null : d;
};
const num = (v: unknown) => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
const str = (v: unknown) => (v == null || v === "" ? null : String(v));

type Found = {
  key: string;
  venue: string;
  kind: ProblemKind | null;
  source: "ebay" | "message" | "claim" | "todd";
  orderId: string | null;
  orderRef: string | null;
  itemId: string | null;
  itemTitle: string | null;
  caseId: string | null;
  at: Date;
  escalated?: boolean;
  refunded?: number | null;
  closed?: boolean;
};

/**
 * File one finding. A package has one problem row: a later notice about the
 * same request, the same order or (when the order isn't in the ship queue)
 * the same item joins the row that is already there.
 */
async function file(f: Found): Promise<"opened" | "updated"> {
  const [had] = await rows(sql`
    SELECT id, kind, kind_by FROM comms_problems
    WHERE ${f.key} = ANY(keys)
       OR (${f.orderId}::uuid IS NOT NULL AND ship_order_id = ${f.orderId}::uuid)
       OR (${f.orderRef}::text IS NOT NULL AND order_ref = ${f.orderRef})
       OR (${f.orderId}::uuid IS NULL AND ${f.orderRef}::text IS NULL AND ${f.itemId}::text IS NOT NULL AND ship_order_id IS NULL
           AND ebay_item_id = ${f.itemId} AND opened_at > ${f.at.toISOString()}::timestamptz - interval '90 days')
    ORDER BY (${f.key} = ANY(keys)) DESC, opened_at DESC
    LIMIT 1`);
  if (!had) {
    await db.execute(sql`
      INSERT INTO comms_problems (keys, venue, kind, source, kind_by, ship_order_id, order_ref, ebay_item_id, item_title, case_id, opened_at, escalated, refunded, closed_at)
      VALUES (ARRAY[${f.key}]::text[], ${f.venue}, ${f.kind ?? "other"}, ${f.source}, ${f.source === "todd" ? "todd" : null}, ${f.orderId}::uuid, ${f.orderRef}, ${f.itemId}, ${f.itemTitle?.slice(0, 200) ?? null},
              ${f.caseId}::uuid, ${f.at.toISOString()}::timestamptz, ${!!f.escalated}, ${f.refunded ?? null}::numeric, ${f.closed ? f.at.toISOString() : null}::timestamptz)`);
    return "opened";
  }
  // Todd's own reading of what went wrong is never overwritten.
  const kind = had.kind_by === "todd" || !isProblemKind(had.kind) ? String(had.kind) : mergeKind(had.kind, f.kind);
  await db.execute(sql`
    UPDATE comms_problems SET
      keys = CASE WHEN ${f.key} = ANY(keys) THEN keys ELSE array_append(keys, ${f.key}) END,
      kind = ${kind},
      source = CASE WHEN ${f.source} = 'ebay' AND source = 'message' THEN 'ebay' ELSE source END,
      ship_order_id = COALESCE(ship_order_id, ${f.orderId}::uuid),
      order_ref = COALESCE(order_ref, ${f.orderRef}),
      ebay_item_id = COALESCE(ebay_item_id, ${f.itemId}),
      item_title = COALESCE(item_title, ${f.itemTitle?.slice(0, 200) ?? null}),
      case_id = COALESCE(case_id, ${f.caseId}::uuid),
      opened_at = LEAST(opened_at, ${f.at.toISOString()}::timestamptz),
      escalated = escalated OR ${!!f.escalated},
      refunded = CASE WHEN ${f.refunded ?? null}::numeric IS NULL THEN refunded ELSE GREATEST(COALESCE(refunded, 0), ${f.refunded ?? null}::numeric) END,
      closed_at = COALESCE(closed_at, ${f.closed ? f.at.toISOString() : null}::timestamptz),
      updated_at = now()
    WHERE id = ${String(had.id)}::uuid`);
  return "updated";
}

type OrderHit = { id: string; ref: string | null; soldAt: Date | null; title: string | null };
const hit = (r: R | undefined): OrderHit | null => (r ? { id: String(r.id), ref: str(r.venue_order_id), soldAt: date(r.sold_at), title: str(r.title) } : null);
const TITLE = sql`(SELECT l.title FROM ship_order_lines l WHERE l.order_id = o.id ORDER BY l.title LIMIT 1) AS title`;

/** The eBay order a notice is about: by its order number, else the newest sale of that item before the notice. */
async function orderForNotice(orderRef: string | null, itemId: string | null, at: Date): Promise<OrderHit | null> {
  if (orderRef) {
    const o = hit((await rows(sql`SELECT o.id, o.venue_order_id, o.sold_at, ${TITLE} FROM ship_orders o WHERE o.venue = 'ebay' AND o.venue_order_id = ${orderRef} AND o.status <> 'merged' LIMIT 1`))[0]);
    if (o) return o;
  }
  if (!itemId) return null;
  return hit(
    (
      await rows(sql`
        SELECT o.id, o.venue_order_id, o.sold_at, (SELECT l.title FROM ship_order_lines l WHERE l.order_id = o.id AND l.ebay_item_id = ${itemId} LIMIT 1) AS title
        FROM ship_orders o
        WHERE o.venue = 'ebay' AND o.status <> 'merged' AND o.sold_at <= ${at.toISOString()}::timestamptz + interval '1 day' AND o.sold_at > ${at.toISOString()}::timestamptz - interval '120 days'
          AND EXISTS (SELECT 1 FROM ship_order_lines l WHERE l.order_id = o.id AND l.ebay_item_id = ${itemId})
        ORDER BY o.sold_at DESC LIMIT 1`)
    )[0]
  );
}

/** The order a buyer is writing about: theirs on that venue, sold before they wrote; the one for this listing first. */
async function orderForBuyer(venue: string, username: string, itemId: string | null, at: Date): Promise<OrderHit | null> {
  return hit(
    (
      await rows(sql`
        SELECT o.id, o.venue_order_id, o.sold_at, ${TITLE}
        FROM ship_orders o
        WHERE o.venue = ${venue} AND lower(o.buyer_username) = lower(${username}) AND o.status <> 'merged'
          AND o.sold_at <= ${at.toISOString()}::timestamptz AND o.sold_at > ${at.toISOString()}::timestamptz - interval '120 days'
        ORDER BY EXISTS (SELECT 1 FROM ship_order_lines l WHERE l.order_id = o.id AND l.ebay_item_id = ${itemId ?? ""}) DESC, o.sold_at DESC
        LIMIT 1`)
    )[0]
  );
}

export type ProblemSync = { scanned: number; opened: number; updated: number; errors: string[]; ready: boolean };
const PER_RUN = 100;

/**
 * Read inbox cases that are new or have a new buyer message since they were
 * last read, oldest first, and file what they show. Then fold in shipping
 * claims, which are problems by definition.
 */
export async function syncProblems(): Promise<ProblemSync> {
  const out: ProblemSync = { scanned: 0, opened: 0, updated: 0, errors: [], ready: true };
  let due: R[];
  try {
    due = await rows(sql`
      SELECT c.id, c.venue, c.kind, c.title, c.ref_type, c.ref_id, c.buyer_username, c.created_at, COALESCE(c.last_inbound_at, c.last_message_at, c.created_at) AS at,
             COALESCE((SELECT json_agg(json_build_object('at', m.sent_at, 'text', left(m.body, 4000)) ORDER BY m.sent_at)
                       FROM comms_messages m WHERE m.case_id = c.id AND m.direction = 'in'), '[]'::json) AS msgs
      FROM comms_cases c
      LEFT JOIN comms_problem_scans s ON s.case_id = c.id
      WHERE c.kind IN ('ebay_notice', 'message', 'comment')
        AND (s.case_id IS NULL OR s.scanned_at < COALESCE(c.last_inbound_at, c.last_message_at, c.created_at))
      ORDER BY COALESCE(c.last_inbound_at, c.last_message_at, c.created_at) ASC
      LIMIT ${PER_RUN}`);
  } catch {
    out.ready = false; // migration 0065 not run yet
    return out;
  }
  const done: string[] = [];
  const count = (r: "opened" | "updated") => (r === "opened" ? out.opened++ : out.updated++);
  for (const c of due) {
    const id = String(c.id);
    const at = date(c.at) ?? new Date();
    const msgs = (Array.isArray(c.msgs) ? (c.msgs as R[]) : []).map((m): BuyerLine => ({ at: date(m.at), text: str(m.text) }));
    const itemId = c.ref_type === "listing" ? str(c.ref_id) : null;
    try {
      if (c.kind === "ebay_notice") {
        const body = msgs.map((m) => m.text ?? "").join(" ");
        // eBay sometimes sends a notice's text a sync later; read it then.
        if (!body.trim() && Date.now() - at.getTime() < 86400_000) continue;
        const ev = readNotice(str(c.title), body);
        if (ev) {
          const o = await orderForNotice(ev.orderRef, itemId, at);
          const key = ev.key ?? `${ev.kind ?? "other"}:${o?.ref ?? itemId ?? id}`;
          count(await file({ key, venue: "ebay", kind: ev.kind, source: "ebay", orderId: o?.id ?? null, orderRef: ev.orderRef ?? o?.ref ?? null, itemId, itemTitle: o?.title ?? null, caseId: id, at, escalated: ev.escalated, refunded: ev.refunded, closed: ev.closed }));
        }
      } else if (c.buyer_username && readMessages(msgs)) {
        // Only a buyer who has an order can have a problem with one; and only
        // what they wrote after it sold counts.
        const o = await orderForBuyer(String(c.venue), String(c.buyer_username), itemId, at);
        const said = o ? readMessages(msgs, o.soldAt) : null;
        if (o && said) count(await file({ key: `msg:${id}`, venue: String(c.venue), kind: said.kind, source: "message", orderId: o.id, orderRef: o.ref, itemId, itemTitle: o.title, caseId: id, at: said.at ?? at }));
      }
      done.push(id);
    } catch (err) {
      out.errors.push(`problems: ${err instanceof Error ? err.message.slice(0, 160) : "error"}`);
      if (out.errors.length >= 3) break;
    }
  }
  out.scanned = done.length;
  if (done.length) {
    await db.execute(sql`
      INSERT INTO comms_problem_scans (case_id, scanned_at)
      SELECT x::uuid, now() FROM unnest(ARRAY[${sql.join(done.map((d) => sql`${d}`), sql`, `)}]::text[]) AS x
      ON CONFLICT (case_id) DO UPDATE SET scanned_at = now()`);
  }
  // Claims Todd started (COMMS-6b). Quiet when that table isn't there.
  try {
    const claims = await rows(sql`
      SELECT cl.id, cl.ship_order_id, cl.case_id, cl.reason, cl.created_at, o.venue, o.venue_order_id, ${TITLE}
      FROM comms_claims cl JOIN ship_orders o ON o.id = cl.ship_order_id
      WHERE NOT EXISTS (SELECT 1 FROM comms_problems p WHERE ('claim:' || cl.id::text) = ANY(p.keys))
      LIMIT 50`);
    for (const cl of claims) {
      count(await file({ key: `claim:${String(cl.id)}`, venue: String(cl.venue), kind: cl.reason === "damaged" ? "damaged" : "not_received", source: "claim", orderId: String(cl.ship_order_id), orderRef: str(cl.venue_order_id), itemId: null, itemTitle: str(cl.title), caseId: str(cl.case_id), at: date(cl.created_at) ?? new Date() }));
    }
  } catch {
    /* no claims table on this database */
  }
  return out;
}

// ── Todd's own marks ──

export type MarkResult = { ok: true } | { ok: false; error: string };

/** Todd says what went wrong (or changes what was guessed). With no `id`, it is filed against the case and its order. */
export async function markProblem(input: { id?: unknown; caseId?: unknown; orderId?: unknown; kind?: unknown }): Promise<MarkResult> {
  if (!isProblemKind(input.kind)) return { ok: false, error: "Pick what went wrong." };
  const kind = input.kind;
  if (UUID.test(String(input.id ?? ""))) {
    const done = await rows(sql`UPDATE comms_problems SET kind = ${kind}, kind_by = 'todd', dismissed = false, updated_at = now() WHERE id = ${String(input.id)}::uuid RETURNING id`);
    return done.length ? { ok: true } : { ok: false, error: "That problem isn't on file any more." };
  }
  const caseId = UUID.test(String(input.caseId ?? "")) ? String(input.caseId) : null;
  const orderId = UUID.test(String(input.orderId ?? "")) ? String(input.orderId) : null;
  if (!caseId && !orderId) return { ok: false, error: "Nothing to file it against." };
  const [c] = caseId ? await rows(sql`SELECT venue, ref_type, ref_id FROM comms_cases WHERE id = ${caseId}::uuid LIMIT 1`) : [];
  const [o] = orderId ? await rows(sql`SELECT o.venue, o.venue_order_id, ${TITLE} FROM ship_orders o WHERE o.id = ${orderId}::uuid LIMIT 1`) : [];
  if (!c && !o) return { ok: false, error: "Couldn't find that conversation or order." };
  await file({ key: caseId ? `msg:${caseId}` : `order:${orderId}`, venue: String(o?.venue ?? c?.venue), kind, source: "todd", orderId: o ? orderId : null, orderRef: str(o?.venue_order_id), itemId: c?.ref_type === "listing" ? str(c.ref_id) : null, itemTitle: str(o?.title), caseId, at: new Date() });
  // `file` joins an existing row without changing a kind; this is Todd's word, so set it.
  await db.execute(sql`
    UPDATE comms_problems SET kind = ${kind}, kind_by = 'todd', dismissed = false, updated_at = now()
    WHERE ${caseId ? `msg:${caseId}` : `order:${orderId}`} = ANY(keys)`);
  return { ok: true };
}

/**
 * Todd sent a refund on the marketplace (COMMS-6f) and notes it here so the
 * problem report has it. Bookkeeping only: nothing here refunds anyone.
 * eBay's own "has been refunded" notice joins the same row when it arrives.
 */
export async function recordRefund(input: { caseId?: unknown; orderId?: unknown; amount?: unknown; kind?: unknown }): Promise<MarkResult> {
  const orderId = UUID.test(String(input.orderId ?? "")) ? String(input.orderId) : null;
  const caseId = UUID.test(String(input.caseId ?? "")) ? String(input.caseId) : null;
  const amount = Math.round(Number(input.amount) * 100) / 100;
  if (!orderId) return { ok: false, error: "Which order was refunded?" };
  if (!Number.isFinite(amount) || amount <= 0) return { ok: false, error: "Enter the amount refunded." };
  const kind = input.kind == null || input.kind === "" ? null : isProblemKind(input.kind) ? input.kind : undefined;
  if (kind === undefined) return { ok: false, error: "Pick what went wrong." };
  const [o] = await rows(sql`SELECT o.venue, o.venue_order_id, o.order_total, ${TITLE} FROM ship_orders o WHERE o.id = ${orderId}::uuid LIMIT 1`);
  if (!o) return { ok: false, error: "Couldn't find that order." };
  const total = num(o.order_total);
  if (total != null && amount > total + 0.005) return { ok: false, error: `That is more than the order's total of $${total.toFixed(2)}.` };
  const key = `order:${orderId}`;
  await file({ key, venue: String(o.venue), kind: kind ?? "refund", source: "todd", orderId, orderRef: str(o.venue_order_id), itemId: null, itemTitle: str(o.title), caseId, at: new Date(), refunded: amount });
  // `file` keeps the larger of two amounts; this is Todd's own figure, so it stands as typed.
  await db.execute(sql`
    UPDATE comms_problems SET refunded = ${amount}::numeric, dismissed = false,
      kind = CASE WHEN ${kind}::text IS NULL THEN kind ELSE ${kind} END,
      kind_by = CASE WHEN ${kind}::text IS NULL THEN kind_by ELSE 'todd' END, updated_at = now()
    WHERE ${key} = ANY(keys)`);
  return { ok: true };
}

/** Refunds on file for these orders, for the order cards on a case. */
export async function refundsForOrders(orderIds: string[]): Promise<Map<string, { refunded: number; kind: ProblemKind }>> {
  const out = new Map<string, { refunded: number; kind: ProblemKind }>();
  const ids = orderIds.filter((x) => UUID.test(x));
  if (!ids.length) return out;
  try {
    for (const r of await rows(sql`SELECT ship_order_id, refunded, kind FROM comms_problems WHERE refunded IS NOT NULL AND NOT dismissed AND ship_order_id IN (${sql.join(ids.map((x) => sql`${x}::uuid`), sql`, `)})`)) {
      const amount = num(r.refunded);
      if (amount != null) out.set(String(r.ship_order_id), { refunded: amount, kind: isProblemKind(r.kind) ? r.kind : "other" });
    }
  } catch {
    /* not migrated yet */
  }
  return out;
}

/** "Not a problem": kept on file (so it isn't found again) but left out of every count. */
export async function dismissProblem(id: unknown, dismissed: boolean): Promise<boolean> {
  if (!UUID.test(String(id ?? ""))) return false;
  return (await rows(sql`UPDATE comms_problems SET dismissed = ${dismissed}, updated_at = now() WHERE id = ${String(id)}::uuid RETURNING id`)).length > 0;
}

// ── reading ──

export type ProblemRow = {
  id: string;
  venue: string;
  kind: ProblemKind;
  source: string;
  kindBy: string | null;
  orderId: string | null;
  orderRef: string | null;
  itemTitle: string | null;
  caseId: string | null;
  openedAt: string;
  escalated: boolean;
  refunded: number | null;
  closedAt: string | null;
  dismissed: boolean;
};

const toRow = (r: R): ProblemRow => ({
  id: String(r.id),
  venue: String(r.venue),
  kind: isProblemKind(r.kind) ? r.kind : "other",
  source: String(r.source),
  kindBy: str(r.kind_by),
  orderId: str(r.ship_order_id),
  orderRef: str(r.order_ref),
  itemTitle: str(r.item_title),
  caseId: str(r.case_id),
  openedAt: (date(r.opened_at) ?? new Date()).toISOString(),
  escalated: !!r.escalated,
  refunded: num(r.refunded),
  closedAt: date(r.closed_at)?.toISOString() ?? null,
  dismissed: !!r.dismissed,
});

/** The problem on file for a case or any of its orders (dismissed ones included, so the page can say so). */
export async function problemFor(caseId: string, orderIds: string[]): Promise<ProblemRow | null> {
  const ids = orderIds.filter((x) => UUID.test(x));
  try {
    const [r] = await rows(sql`
      SELECT * FROM comms_problems
      WHERE case_id = ${caseId}::uuid ${ids.length ? sql`OR ship_order_id IN (${sql.join(ids.map((x) => sql`${x}::uuid`), sql`, `)})` : sql``}
      ORDER BY dismissed ASC, opened_at DESC LIMIT 1`);
    return r ? toRow(r) : null;
  } catch {
    return null; // not migrated yet
  }
}

export type ClaimMoney = { tracked: number; filed: number; paid: number; denied: number; paidAmount: number };
export type ReportView = { ready: boolean; days: number; since: string; report: Report; list: ProblemRow[]; dismissed: ProblemRow[]; claims: ClaimMoney; scanned: number; toScan: number };

export const REPORT_DAYS = [30, 90, 365] as const;

/** Everything /admin/inbox/report shows, for packages shipped in the last `days` days. */
export async function problemReport(daysIn: number): Promise<ReportView> {
  const days = (REPORT_DAYS as readonly number[]).includes(daysIn) ? daysIn : 90;
  const since = new Date(Date.now() - days * 86400_000);
  const empty: ReportView = { ready: false, days, since: since.toISOString(), report: buildReport([], [], since), list: [], dismissed: [], claims: { tracked: 0, filed: 0, paid: 0, denied: 0, paidAmount: 0 }, scanned: 0, toScan: 0 };
  let probRows: R[];
  try {
    probRows = await rows(sql`SELECT * FROM comms_problems WHERE opened_at > now() - interval '500 days' ORDER BY opened_at DESC LIMIT 2000`);
  } catch {
    return empty; // migration 0065 not run yet
  }
  const all = probRows.map(toRow);
  const live = all.filter((p) => !p.dismissed);
  let pkgRows: R[] = [];
  try {
    pkgRows = await rows(sql`
      SELECT o.id, o.venue, o.shipped_at, o.tracking_number, n.label_via
      FROM ship_orders o LEFT JOIN ship_label_notes n ON n.venue = o.venue AND n.order_ref = o.venue_order_id
      WHERE o.shipped_at >= ${since.toISOString()}::timestamptz AND o.status NOT IN ('merged', 'cancelled')`);
  } catch {
    // No label notes table (0063): the packages still count, without the Pirate Ship split.
    pkgRows = await rows(sql`SELECT o.id, o.venue, o.shipped_at, o.tracking_number, NULL AS label_via FROM ship_orders o WHERE o.shipped_at >= ${since.toISOString()}::timestamptz AND o.status NOT IN ('merged', 'cancelled')`).catch(() => []);
  }
  const pkgs: Pkg[] = pkgRows.flatMap((r) => {
    const shippedAt = date(r.shipped_at);
    const via = str(r.label_via) ?? (r.venue === "tes" || r.venue === "fia" ? "pirate_ship" : null);
    return shippedAt ? [{ id: String(r.id), venue: String(r.venue), shippedAt, trackingNumber: str(r.tracking_number), labelVia: via }] : [];
  });
  const probs: Prob[] = live.map((p) => ({ id: p.id, venue: p.venue, kind: p.kind, orderId: p.orderId, openedAt: new Date(p.openedAt), escalated: p.escalated, refunded: p.refunded, source: p.source }));
  const report = buildReport(pkgs, probs, since);
  const counted = new Set(report.counted);
  const inList = (p: ProblemRow) => counted.has(p.id) || new Date(p.openedAt).getTime() >= since.getTime();
  const claims = { ...empty.claims };
  try {
    const [c] = await rows(sql`
      SELECT count(*)::int AS tracked, count(*) FILTER (WHERE status = 'filed')::int AS filed, count(*) FILTER (WHERE status = 'paid')::int AS paid,
             count(*) FILTER (WHERE status = 'denied')::int AS denied, COALESCE(sum(paid_amount) FILTER (WHERE status = 'paid'), 0) AS paid_amount
      FROM comms_claims WHERE created_at >= ${since.toISOString()}::timestamptz`);
    if (c) Object.assign(claims, { tracked: Number(c.tracked), filed: Number(c.filed), paid: Number(c.paid), denied: Number(c.denied), paidAmount: num(c.paid_amount) ?? 0 });
  } catch {
    /* no claims table */
  }
  let scanned = 0;
  let toScan = 0;
  try {
    const [s] = await rows(sql`
      SELECT (SELECT count(*)::int FROM comms_problem_scans) AS scanned,
             (SELECT count(*)::int FROM comms_cases c LEFT JOIN comms_problem_scans s ON s.case_id = c.id
              WHERE c.kind IN ('ebay_notice', 'message', 'comment') AND (s.case_id IS NULL OR s.scanned_at < COALESCE(c.last_inbound_at, c.last_message_at, c.created_at))) AS todo`);
    scanned = Number(s?.scanned ?? 0);
    toScan = Number(s?.todo ?? 0);
  } catch {
    /* counts are a courtesy */
  }
  return { ready: true, days, since: since.toISOString(), report, list: live.filter(inList).slice(0, 80), dismissed: all.filter((p) => p.dismissed && inList(p)).slice(0, 20), claims, scanned, toScan };
}
