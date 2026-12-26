// GET /api/cron/scenes, every 20 minutes: make scene photos for new listings
// (lib/scenes/build.ts). Does nothing until migration 0078 has run and
// "Make photos" is on at /admin/scenes.
import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { buildScenes, scenesReady } from "@/lib/scenes/build";

export const runtime = "nodejs";
export const maxDuration = 300;
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const ok = (secret && req.headers.get("authorization") === `Bearer ${secret}`) || !!(await auth())?.user;
  if (!ok) return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  if (!(await scenesReady().catch(() => false))) return NextResponse.json({ ok: true, ready: false });
  return NextResponse.json({ ok: true, ready: true, ...(await buildScenes(230_000)) });
}
