// POST /api/admin/listings/:id/search-terms  { title? }         → AI picks broad and tight words
// PUT  /api/admin/listings/:id/search-terms  { broad, tight, title? } → Todd's own words (both empty clears)
// Only words are made and saved. FIA never requests a WorthPoint page: Todd
// opens the links himself (see lib/listings/search-terms.ts). Signed-in admin only.

import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { saveSearchTerms, suggestSearchTerms } from "@/lib/listings/writer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const str = (v: unknown) => (typeof v === "string" ? v.slice(0, 300) : null);

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const r = await suggestSearchTerms(params.id, { title: str(b.title), who: session.user.email ?? "admin" });
  return NextResponse.json(r, { status: r.ok ? 200 : r.status });
}

export async function PUT(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!b) return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  const r = await saveSearchTerms(params.id, { broad: str(b.broad), tight: str(b.tight) }, str(b.title));
  return NextResponse.json(r, { status: r.ok ? 200 : r.status });
}
