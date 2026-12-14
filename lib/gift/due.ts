// Gift certificates (GIFT-1): the catch-up the cron runs. Dated sends go
// out on their day; anything that should have been emailed at purchase and
// wasn't (Resend was down, the webhook was cut short) goes out now.

import { sql } from "drizzle-orm";
import { db } from "@/db";
import { centralDay } from "./core";
import { cardsForOrder } from "./ledger";
import { sendBuyerMail, sendRecipientMail } from "./mail";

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
