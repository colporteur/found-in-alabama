// Gift certificates (GIFT-1): the on/off switch. Until Todd turns it on at
// /admin/gift-cards, the pages, the cart box and the checkout branch only
// work for a signed-in admin, so the whole flow can be tried on the live
// sites before any customer sees it.

import { sql } from "drizzle-orm";
import { db } from "@/db";
import { auth } from "@/auth";

type Row = Record<string, unknown>;
async function rows(q: ReturnType<typeof sql>): Promise<Row[]> {
  const res = (await db.execute(q)) as { rows?: Row[] };
  return res.rows ?? [];
}

let memo: { at: number; on: boolean } | null = null;

/** Is the feature switched on for everyone? Remembered for a minute; any
 *  failure (table missing, database down) reads as off. */
export async function giftEnabled(): Promise<boolean> {
  if (memo && Date.now() - memo.at < 60_000) return memo.on;
  let on = false;
  try {
    const [r] = await rows(sql`
      SELECT (SELECT value FROM app_settings WHERE key = 'gift_cards') AS value,
             to_regclass('public.gift_cards') IS NOT NULL AS ready`);
    const v = r?.value as { enabled?: unknown } | null | undefined;
    on = !!r?.ready && v?.enabled === true;
  } catch {
    on = false;
  }
  memo = { at: Date.now(), on };
  return on;
}

export async function setGiftEnabled(on: boolean): Promise<void> {
  await merge({ enabled: on });
}

/** Keeps whatever else is stored under the key. */
async function merge(patch: Record<string, unknown>): Promise<void> {
  await db.execute(sql`
    INSERT INTO app_settings (key, value, updated_at) VALUES ('gift_cards', ${JSON.stringify(patch)}::jsonb, now())
    ON CONFLICT (key) DO UPDATE SET value = app_settings.value || EXCLUDED.value, updated_at = now()`);
  memo = null;
}

/** When a purchase waits for Todd before its certificate is emailed. */
export type GiftReview = {
  /** Hold when Stripe rates the payment's risk above normal. */
  holdRisk: boolean;
  /** Hold certificates of this amount or more; null = no amount rule. */
  holdAtCents: number | null;
};
export const DEFAULT_GIFT_REVIEW: GiftReview = { holdRisk: true, holdAtCents: null };

/** Pure: clean review rules from storage or the form. */
export function parseGiftReview(raw: unknown): GiftReview {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const at = Number(r.holdAtCents);
  return { holdRisk: r.holdRisk !== false, holdAtCents: Number.isInteger(at) && at > 0 ? at : null };
}

export async function giftReview(): Promise<GiftReview> {
  try {
    const [r] = await rows(sql`SELECT value FROM app_settings WHERE key = 'gift_cards'`);
    return parseGiftReview(r?.value ?? null);
  } catch {
    return DEFAULT_GIFT_REVIEW;
  }
}

export async function saveGiftReview(raw: unknown): Promise<void> {
  const r = parseGiftReview(raw);
  await merge({ holdRisk: r.holdRisk, holdAtCents: r.holdAtCents });
}

/** A note the cron leaves when it cannot read delivery results from
 *  Resend (the key on Vercel can send but not read). */
export async function deliveryCheckProblem(): Promise<string | null> {
  try {
    const [r] = await rows(sql`SELECT value FROM app_settings WHERE key = 'gift_cards'`);
    const v = (r?.value ?? {}) as { deliveryProblem?: unknown };
    return typeof v.deliveryProblem === "string" && v.deliveryProblem ? v.deliveryProblem : null;
  } catch {
    return null;
  }
}
export async function setDeliveryCheckProblem(problem: string | null): Promise<void> {
  await merge({ deliveryProblem: problem });
}

/** May this request use gift certificates? Everyone once switched on;
 *  before that, a signed-in admin only. */
export async function giftOpen(): Promise<boolean> {
  if (await giftEnabled()) return true;
  try {
    const session = await auth();
    return !!session?.user;
  } catch {
    return false;
  }
}
