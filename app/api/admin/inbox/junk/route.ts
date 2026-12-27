// POST /api/admin/inbox/junk — turn a junk filter on or off, or dismiss a
// suggestion (signed-in admin only). { id, status: "on" | "off" | "dismissed" }

import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { resolveJunkCases } from "@/lib/comms/email-ingest";
import { junkReady, NOT_READY, setRule } from "@/lib/comms/junk";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!(await junkReady())) return NextResponse.json({ error: NOT_READY }, { status: 503 });
  const body = (await req.json().catch(() => null)) as { id?: string; status?: string } | null;
  const status = body?.status;
  if (status !== "on" && status !== "off" && status !== "dismissed") return NextResponse.json({ error: "Bad status" }, { status: 400 });
  const r = await setRule(String(body?.id ?? ""), status, session.user.email ?? "admin");
  if (!r.ok) return NextResponse.json({ error: "No such filter." }, { status: 404 });
  const cleared = status === "on" ? await resolveJunkCases() : 0;
  return NextResponse.json({ ...r, cleared });
}
