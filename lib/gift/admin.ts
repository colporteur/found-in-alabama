// Gift certificates (GIFT-1): what /admin/gift-cards reads.

import { sql } from "drizzle-orm";
import { db } from "@/db";
import { outstandingCents, toCard, type GiftCard } from "./ledger";

type Row = Record<string, unknown>;
async function rows(q: ReturnType<typeof sql>): Promise<Row[]> {
  const res = (await db.execute(q)) as { rows?: Row[] };
  return res.rows ?? [];
}

/** Paid-for certificates, newest first (or one by id). Never-paid rows
 *  from abandoned checkouts are left out. */
export async function adminCards(opts: { id?: string; limit?: number } = {}): Promise<GiftCard[]> {
  const found = opts.id
    ? await rows(sql`SELECT * FROM gift_cards WHERE id = ${opts.id}::uuid`)
    : await rows(sql`SELECT * FROM gift_cards WHERE status <> 'pending' ORDER BY COALESCE(issued_at, created_at) DESC LIMIT ${opts.limit ?? 200}`);
  return found.map(toCard);
}

export async function adminTotals(): Promise<{ outstandingCents: number; soldCents: number; sold: number; redeemedCents: number; toMail: number }> {
  const [r] = await rows(sql`
    SELECT COALESCE(sum(amount_cents) FILTER (WHERE status <> 'pending'), 0)::int AS sold_cents,
           count(*) FILTER (WHERE status <> 'pending')::int AS sold,
           count(*) FILTER (WHERE status = 'active' AND delivery = 'mail' AND mailed_at IS NULL)::int AS to_mail
    FROM gift_cards`);
  const [t] = await rows(sql`SELECT COALESCE(sum(amount_cents), 0)::int AS cents FROM gift_card_tx WHERE kind = 'redeem'`);
  return { outstandingCents: await outstandingCents(), soldCents: Number(r?.sold_cents ?? 0), sold: Number(r?.sold ?? 0), redeemedCents: Number(t?.cents ?? 0), toMail: Number(r?.to_mail ?? 0) };
}
