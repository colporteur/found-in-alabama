// POST /api/admin/scenes (admin session): the scene photo switches, hiding
// one photo, and "Make some now".
//   { settings: { show, make, off } } | { hide: draftId or eBay number, hidden: bool } | { build: true }
import { NextRequest, NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { auth } from "@/auth";
import { db } from "@/db";
import { buildScenes, scenesReady } from "@/lib/scenes/build";
import { refreshItemPages } from "@/lib/scenes/purge";
import { setSceneSettings } from "@/lib/scenes/settings";

export const runtime = "nodejs";
export const maxDuration = 300;
export const dynamic = "force-dynamic";

const fail = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status });

export async function POST(req: NextRequest) {
  if (!(await auth())?.user) return fail("Unauthorized", 401);
  const body = (await req.json().catch(() => null)) as { settings?: unknown; hide?: unknown; hidden?: unknown; build?: unknown } | null;
  if (!body) return fail("Invalid JSON");
  if (body.settings !== undefined) {
    const settings = await setSceneSettings(body.settings);
    refreshItemPages();
    return NextResponse.json({ ok: true, settings });
  }
  if (!(await scenesReady())) return fail("Run npm run db:migrate first (migration 0078).");
  if (typeof body.hide === "string" && /^[0-9a-f-]{36}$/i.test(body.hide)) {
    await db.execute(sql`UPDATE scene_photos SET hidden = ${body.hidden === true} WHERE draft_id = ${body.hide}::uuid`);
    refreshItemPages();
    return NextResponse.json({ ok: true });
  }
  if (typeof body.hide === "string" && /^\d{6,20}$/.test(body.hide)) {
    await db.execute(sql`UPDATE scene_photos_older SET hidden = ${body.hidden === true} WHERE item_id = ${body.hide}`);
    refreshItemPages();
    return NextResponse.json({ ok: true });
  }
  if (body.build === true) return NextResponse.json({ ok: true, report: await buildScenes(45_000) });
  return fail("Nothing to do");
}
