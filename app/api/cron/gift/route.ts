// GET /api/cron/gift — GIFT-1 housekeeping, every 15 minutes:
//   - emails gift certificates whose send date has arrived (US Central),
//     and any whose first send failed;
//   - sends buyer confirmations that failed the first time;
//   - gives back money held by checkouts that never finished;
//   - asks Resend whether recent certificate emails arrived, and alerts
//     the buyer and Todd about a bounce.
// Does nothing until migration 0074 has run.

import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { giftReady, releaseExpiredHolds } from "@/lib/gift/ledger";
import { forgetOldTries } from "@/lib/gift/limit";
import { checkGiftDeliveries, sendDueGiftMail } from "@/lib/gift/due";
import { deliveryCheckProblem, setDeliveryCheckProblem } from "@/lib/gift/settings";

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
  await forgetOldTries();
  const sent = await sendDueGiftMail();
  // Bounce alerts: ask Resend what became of recent emails.
  const delivery = await checkGiftDeliveries().catch((err) => (console.error("[gift cron] delivery check failed", err), { checked: 0, bounced: 0, blocked: false }));
  const had = await deliveryCheckProblem();
  if (delivery.blocked && !had) await setDeliveryCheckProblem("The Resend key on Vercel can send email but is not allowed to read results, so bounces can't be detected.").catch(() => {});
  if (!delivery.blocked && delivery.checked > 0 && had) await setDeliveryCheckProblem(null).catch(() => {});
  return NextResponse.json({ ok: true, ready: true, ...sent, delivery });
}
