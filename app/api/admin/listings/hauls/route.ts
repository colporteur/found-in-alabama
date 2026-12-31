// GET /api/admin/listings/hauls — the published journal hauls, newest first,
// for the Scans page's Haul menu on the PC (Bearer API key) or a signed-in
// admin. Read only; the journal is public anyway.

import { NextRequest, NextResponse } from "next/server";
import { listingCaller } from "@/lib/listings/auth";
import { journalPosts } from "@/lib/books/books";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  if (!(await listingCaller(req))) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const hauls = journalPosts()
    .filter((p) => p.type === "haul")
    .map((p) => ({ slug: p.slug, title: p.title, date: p.date }));
  return NextResponse.json({ ok: true, hauls });
}
