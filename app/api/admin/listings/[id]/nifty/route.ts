// POST /api/admin/listings/:id/nifty  { niftyId?, warnings?, error? }
// The extension reports the Nifty draft it created for an approved draft
// (→ status in_nifty) or why it couldn't. API key or session.
// { edit: true, ok, venues?, warnings?, error? }: it edited the existing Nifty
// item of a reopened listing (lib/listings/reopen.ts) → published again.

import { NextRequest, NextResponse } from "next/server";
import { listingCaller } from "@/lib/listings/auth";
import { recordNiftyResult } from "@/lib/listings/nifty";
import { recordNiftyEdit } from "@/lib/listings/reopen";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const who = await listingCaller(req);
  if (!who) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!/^[0-9a-f-]{36}$/i.test(params.id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const b = (await req.json().catch(() => ({}))) as { niftyId?: unknown; warnings?: unknown; error?: unknown; edit?: unknown; ok?: unknown; venues?: unknown };
  if (b.edit === true) {
    const e = await recordNiftyEdit(params.id, {
      ok: b.ok === true,
      warnings: Array.isArray(b.warnings) ? b.warnings.map(String) : [],
      error: typeof b.error === "string" ? b.error : null,
      venues: b.venues && typeof b.venues === "object" ? (b.venues as Record<string, string>) : null,
    });
    return NextResponse.json(e, { status: e.ok ? 200 : 409 });
  }
  const r = await recordNiftyResult(params.id, {
    niftyId: typeof b.niftyId === "string" ? b.niftyId : null,
    warnings: Array.isArray(b.warnings) ? b.warnings.map(String) : [],
    error: typeof b.error === "string" ? b.error : null,
  });
  return NextResponse.json(r, { status: r.ok ? 200 : 409 });
}
