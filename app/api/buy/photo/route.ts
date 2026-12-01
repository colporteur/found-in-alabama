// POST /api/buy/photo?id=…&token=… — one photo of a submission that
// /api/buy started (WE-BUY-1). Body: the image itself, shrunk in the browser.
// Only the browser holding that submission's token can add to it.

import { NextRequest, NextResponse } from "next/server";
import { MAX_PHOTO_BYTES } from "@/lib/buying/core";
import { tokenOk } from "@/lib/buying/token";
import { buySecret, addPhoto } from "@/lib/buying/offers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(req: NextRequest) {
  const secret = buySecret();
  const id = req.nextUrl.searchParams.get("id") ?? "";
  if (!secret || !UUID.test(id) || !tokenOk(id, req.nextUrl.searchParams.get("token"), secret)) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  if (!/^image\//.test(req.headers.get("content-type") ?? "")) return NextResponse.json({ error: "Send a photo." }, { status: 400 });
  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > MAX_PHOTO_BYTES) return NextResponse.json({ error: "That photo is too large." }, { status: 413 });
  const bytes = new Uint8Array(await req.arrayBuffer());
  if (!bytes.length || bytes.length > MAX_PHOTO_BYTES) return NextResponse.json({ error: "That photo is empty or too large." }, { status: 400 });
  const r = await addPhoto(id, bytes);
  return r.ok ? NextResponse.json(r) : NextResponse.json({ error: r.error }, { status: r.status });
}
