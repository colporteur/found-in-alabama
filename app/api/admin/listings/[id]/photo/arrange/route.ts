// POST /api/admin/listings/:id/photo/arrange
//   { action: "order", ids: [photo id, …] }   every listed photo, in the order wanted
//   { action: "remove", id }                  take one photo off the listing
//   { action: "restore", id }                 put a taken-off photo back
// Signed-in admin only.

import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { removePhoto, reorderPhotos, restorePhoto } from "@/lib/listings/photo-order";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isId = (v: unknown): v is string => typeof v === "string" && UUID.test(v);

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const b = (await req.json().catch(() => ({}))) as { action?: unknown; ids?: unknown; id?: unknown };
  const bad = NextResponse.json({ error: "Bad request" }, { status: 400 });
  if (!isId(params.id)) return bad;
  try {
    if (b.action === "order" && Array.isArray(b.ids) && b.ids.length && b.ids.every(isId)) await reorderPhotos(params.id, b.ids);
    else if (b.action === "remove" && isId(b.id)) await removePhoto(params.id, b.id);
    else if (b.action === "restore" && isId(b.id)) await restorePhoto(params.id, b.id);
    else return bad;
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 409 });
  }
}
