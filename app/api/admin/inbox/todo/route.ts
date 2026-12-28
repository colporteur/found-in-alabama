// GET /api/admin/inbox/todo — which inbox conversations are on Todd's To-Do
// list (signed-in admin only). ?case=<id> for the newest task of one of them.
// Asked after the page has loaded, so the inbox never waits on the To-Do app.

import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { todoTasks } from "@/lib/comms/todo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const r = await todoTasks(req.headers.get("x-vercel-oidc-token"), req.nextUrl.searchParams.get("case") ?? undefined);
  return NextResponse.json(r, { status: r.ok ? 200 : 502 });
}
