// GET /api/books/hauls?since=YYYY-MM-DD — the hauls Todd logged, for the
// expense tracker on his PC (it matches them to bank lines there). Read-only:
// name, date, kind, cost and how it was paid. Nothing comes back the other way.
// Auth: "Authorization: Bearer <BOOKS_EXPORT_KEY>". Without that key set in
// Vercel the route is off.

import { createHash, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { db } from "@/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const digest = (s: string) => createHash("sha256").update(s).digest();

export async function GET(req: NextRequest) {
  const key = (process.env.BOOKS_EXPORT_KEY ?? "").trim();
  if (key.length < 32) return NextResponse.json({ error: "Haul export is off (BOOKS_EXPORT_KEY is not set)." }, { status: 503 });
  const given = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  if (!timingSafeEqual(digest(given), digest(key))) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const since = req.nextUrl.searchParams.get("since") ?? "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(since)) return NextResponse.json({ error: "since must be YYYY-MM-DD" }, { status: 400 });

  const res = (await db.execute(sql`
    SELECT id, name, to_char(acquired_on, 'YYYY-MM-DD') AS date, kind, total_cost, paid_with
    FROM acquisitions WHERE acquired_on >= ${since}::date
    ORDER BY acquired_on, created_at`)) as { rows?: Record<string, unknown>[] };
  const hauls = (res.rows ?? []).map((r) => ({
    id: String(r.id),
    name: String(r.name),
    date: String(r.date),
    kind: (r.kind as string | null) ?? null,
    costCents: r.total_cost == null ? null : Math.round(Number(r.total_cost) * 100),
    paidWith: (r.paid_with as string | null) ?? null,
  }));
  return NextResponse.json({ since, hauls }, { headers: { "Cache-Control": "no-store" } });
}
