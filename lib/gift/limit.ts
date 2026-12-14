// Gift certificates (GIFT-1): a limit on wrong codes. A code is 12 random
// characters, so guessing one is not practical; this just makes sure
// nobody can hammer the code box. A visitor (by a hash of their address)
// who types too many codes that don't exist is locked out of the code box
// for the rest of the hour. Codes that exist are never counted.
//
// Needs migration 0076; before it has run nothing is limited.

import { sql } from "drizzle-orm";
import { db } from "@/db";
import { ipHash } from "@/lib/buying/offers";

type Row = Record<string, unknown>;
async function rows(q: ReturnType<typeof sql>): Promise<Row[]> {
  const res = (await db.execute(q)) as { rows?: Row[] };
  return res.rows ?? [];
}

export const MAX_BAD_CODES_PER_HOUR = 8;
export const TOO_MANY = "Too many codes that didn't match. Please wait an hour and try again, or email us and we'll help.";

/** The visitor behind a request, as a hash; null when it can't be told. */
export function visitorOf(headers: { get(name: string): string | null }): string | null {
  return ipHash(headers.get("x-forwarded-for") ?? headers.get("x-real-ip"));
}

export async function tooManyBadCodes(visitor: string | null): Promise<boolean> {
  if (!visitor) return false;
  try {
    const [r] = await rows(sql`SELECT count(*)::int AS n FROM gift_code_tries WHERE ip_hash = ${visitor} AND at > now() - interval '1 hour'`);
    return Number(r?.n ?? 0) >= MAX_BAD_CODES_PER_HOUR;
  } catch {
    return false;
  }
}

export async function noteBadCode(visitor: string | null): Promise<void> {
  if (!visitor) return;
  await db.execute(sql`INSERT INTO gift_code_tries (ip_hash) VALUES (${visitor})`).catch(() => {});
}

/** Housekeeping for the cron: old rows are no use. */
export async function forgetOldTries(): Promise<void> {
  await db.execute(sql`DELETE FROM gift_code_tries WHERE at < now() - interval '2 days'`).catch(() => {});
}
