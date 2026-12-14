// GET /api/cron/gift — GIFT-1 housekeeping, every 15 minutes:
//   - emails gift certificates whose send date has arrived (US Central),
//     and any whose first send failed;
//   - sends buyer confirmations that failed the first time;
//   - gives back money held by checkouts that never finished.
// Does nothing until migration 0074 has run.

import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { giftReady, releaseExpiredHolds } from "@/lib/gift/ledger";
import { sendDueGiftMail } from "@/lib/gift/due";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

async function authorized(req: NextRequest): Promise<boolean> {
  const secret = process.env.CRON_SECRET;
  const header = req.headers.get("authorization");
  if (secret && header === `Bearer ${secret}`) return true;
  const session = await auth();
  return !!session?.user;
}

export async function GET(req: NextRequest) {
  if (!(await authorized(req))) return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  if (!(await giftReady().catch(() => false))) return NextResponse.json({ ok: true, ready: false });
  await releaseExpiredHolds();
  const sent = await sendDueGiftMail();
  return NextResponse.json({ ok: true, ready: true, ...sent });
}
