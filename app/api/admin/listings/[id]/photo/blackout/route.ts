// POST /api/admin/listings/:id/photo/blackout
//   { position, url, lines: [{ x1, y1, x2, y2, t }] }   black out parts of one photo
//   { position, url, clear: true }                      put the first upload back
// `url` is the photo the page was showing; a photo that changed since is
// refused. On a lot, FIA's numbered cover and merged photos are then made
// again from the new photo. Signed-in admin only.

import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { db } from "@/db";
import { sql } from "drizzle-orm";
import { blackoutPhoto, clearBlackout } from "@/lib/listings/photos";
import { cleanLines } from "@/lib/listings/blackout-core";
import { arrangeFolderLot, folderLotOf } from "@/lib/listings/folder-lot";
import { fitLotPhotos, photoFitOf } from "@/lib/listings/photo-fit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Collages FIA lays out itself are rebuilt. Other covers (from the fronts,
 *  or photos Todd ticked) aren't: the page asks him to make those again. */
async function rebuildCollages(draftId: string, position: number, who: string): Promise<boolean> {
  const res = (await db.execute(sql`
    SELECT d.ai_meta, p.storage_key FROM listing_drafts d
    JOIN draft_photos p ON p.draft_id = d.id AND p.position = ${position}
    WHERE d.id = ${draftId}::uuid`)) as { rows?: Array<{ ai_meta: Record<string, unknown> | null; storage_key: string }> };
  const d = res.rows?.[0];
  // Lines drawn on a collage itself would be lost by rebuilding it.
  if (!d || /\/cover\//.test(d.storage_key)) return false;
  if (folderLotOf(d.ai_meta)) {
    await arrangeFolderLot(draftId, null, who, { rebuildCover: true });
    return true;
  }
  if (d.ai_meta?.lot && photoFitOf(d.ai_meta).text) {
    const fit = await fitLotPhotos(draftId);
    if (fit.error) throw new Error(fit.error);
    return true;
  }
  return false;
}

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const b = (await req.json().catch(() => ({}))) as { position?: unknown; url?: unknown; lines?: unknown; clear?: unknown };
  const position = Number(b.position);
  if (!/^[0-9a-f-]{36}$/i.test(params.id) || !Number.isInteger(position) || typeof b.url !== "string") {
    return NextResponse.json({ error: "Bad request" }, { status: 400 });
  }
  let out: { url: string };
  try {
    out = b.clear === true ? await clearBlackout(params.id, position, b.url) : await blackoutPhoto(params.id, position, b.url, cleanLines(b.lines));
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 409 });
  }
  // The photo itself is saved by now; a collage problem is a warning.
  try {
    return NextResponse.json({ ok: true, ...out, rebuilt: await rebuildCollages(params.id, position, session.user.email ?? "admin") });
  } catch (err) {
    console.warn(`[blackout] ${params.id}: rebuilding the collages failed:`, err);
    return NextResponse.json({ ok: true, ...out, rebuilt: false, warning: "The photo is saved, but the lot's cover and merged photos couldn't be made again." });
  }
}
