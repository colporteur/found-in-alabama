// GET /api/review/status — read-only numbers for the Weekly Review in the To-Do
// app. Only that app, in production, may call it (lib/review/vercel-identity.ts).

import { NextRequest, NextResponse } from "next/server";
import { reviewStatus } from "@/lib/review/status";
import { TODO_PROJECT_ID, isVercelProject } from "@/lib/review/vercel-identity";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  if (!(await isVercelProject(req.headers.get("authorization"), TODO_PROJECT_ID))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return NextResponse.json(await reviewStatus(), { headers: { "Cache-Control": "no-store" } });
}
