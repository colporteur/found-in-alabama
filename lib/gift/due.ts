// Gift certificates (GIFT-1): the catch-up the cron runs. Dated sends go
// out on their day; anything that should have been emailed at purchase and
// wasn't (Resend was down, the webhook was cut short) goes out now.

import { sql } from "drizzle-orm";
import { db } from "@/db";
import { centralDay } from "./core";
import { cardsForOrder } from "./ledger";
import { sendBounceAlerts, sendBuyerMail, sendRecipientMail } from "./mail";

type Row = Record<string, unknown>;
async function rows(q: ReturnType<typeof sql>): Promise<Row[]> {
  const res = (await db.execute(q)) as { rows?: Row[] };
  return res.rows ?? [];
}

export async function sendDueGiftMail(now: Date = new Date()): Promise<{ recipients: number; buyers: number }> {
  const today = centralDay(now);
  // Two minutes' grace, so this never races the webhook's own send.
  const due = await rows(sql`
    SELECT DISTINCT source_order_id FROM gift_cards
    WHERE status = 'active' AND source_order_id IS NOT NULL AND issued_at < now() - interval '2 minutes'
      AND ((delivery = 'email' AND recipient_sent_at IS NULL AND (send_on IS NULL OR send_on <= ${today}::date))
        OR (buyer_sent_at IS NULL AND buyer_email IS NOT NULL))
    LIMIT 40`);
  let recipients = 0;
  let buyers = 0;
  for (const d of due) {
    const cards = await cardsForOrder(String(d.source_order_id));
    for (const c of cards) if (await sendRecipientMail(c, { today })) recipients++;
    if (await sendBuyerMail(cards)) buyers++;
  }
  return { recipients, buyers };
}

// ─── did the code's email arrive? ───────────────────────────────────────────

/** Resend's last_event values that mean the email will never arrive. */
const DEAD = new Set(["bounced", "failed", "suppressed", "canceled"]);
/** ...and the ones that mean it did, so there is nothing more to check. */
const DONE = new Set(["delivered", "opened", "clicked", "complained"]);

/** Pure: what a Resend last_event means for a gift certificate email. */
export function deliveryVerdict(lastEvent: string | null | undefined): "arrived" | "dead" | "waiting" {
  const e = String(lastEvent ?? "").toLowerCase();
  return DEAD.has(e) ? "dead" : DONE.has(e) ? "arrived" : "waiting";
}

/**
 * Asks Resend what became of recent gift certificate emails (GET
 * /emails/:id → last_event). A bounce is recorded, and the buyer and Todd
 * are told once. Emails still on their way are asked about again for four
 * days. Nothing to set up in Resend; it needs a key that may read emails,
 * and says so (blocked) when the key on Vercel can only send.
 */
export async function checkGiftDeliveries(): Promise<{ checked: number; bounced: number; blocked: boolean }> {
  const out = { checked: 0, bounced: 0, blocked: false };
  const apiKey = process.env.RESEND_API_KEY ?? process.env.AUTH_RESEND_KEY;
  if (!apiKey) return out;
  let due: Row[];
  try {
    due = await rows(sql`
      SELECT id, source_order_id, recipient_email_id FROM gift_cards
      WHERE recipient_email_id IS NOT NULL AND recipient_sent_at > now() - interval '4 days'
        AND recipient_sent_at < now() - interval '2 minutes'
        AND (delivery_status IS NULL OR delivery_status NOT IN ('delivered', 'opened', 'clicked', 'complained', 'bounced', 'failed', 'suppressed', 'canceled'))
        AND (delivery_checked_at IS NULL OR delivery_checked_at < now() - interval '10 minutes')
      ORDER BY recipient_sent_at LIMIT 15`);
  } catch {
    return out; // migration 0075 has not run yet
  }
  for (const d of due) {
    let res: Response;
    try {
      res = await fetch(`https://api.resend.com/emails/${encodeURIComponent(String(d.recipient_email_id))}`, {
        headers: { Authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      break;
    }
    if (res.status === 401 || res.status === 403) {
      out.blocked = true;
      break;
    }
    if (!res.ok) continue;
    const json = (await res.json().catch(() => null)) as { last_event?: unknown } | null;
    const event = typeof json?.last_event === "string" ? json.last_event.toLowerCase() : null;
    out.checked++;
    const verdict = deliveryVerdict(event);
    if (verdict !== "dead") {
      await db.execute(sql`UPDATE gift_cards SET delivery_status = ${event}, delivery_checked_at = now() WHERE id = ${String(d.id)}::uuid`);
      continue;
    }
    // Claim the alert so it is sent once even if two runs overlap.
    const claimed = await rows(sql`
      UPDATE gift_cards SET delivery_status = ${event}, delivery_checked_at = now(), bounced_at = now(), bounce_alert_at = now()
      WHERE id = ${String(d.id)}::uuid AND bounce_alert_at IS NULL RETURNING id`);
    if (!claimed.length) continue;
    out.bounced++;
    const card = (await cardsForOrder(String(d.source_order_id))).find((c) => c.id === String(d.id));
    if (card) await sendBounceAlerts(card, event ?? "bounced").catch((err) => console.error("[gift] bounce alert failed", err));
  }
  return out;
}
