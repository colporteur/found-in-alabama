// POST /api/admin/ebay/newsletters
//
// Body: { action: "create", type, haulSlug? }
//       { action: "save", id, subject?, message?, audienceCodes?, itemIds?, categoryId?, scheduleAt? }
//       { action: "schedule", id }   ← Todd's approval: creates it on eBay, scheduled
//       { action: "cancel", id }     ← removes a scheduled one from eBay
//
// Signed-in admin only. Not exposed to the Claude connector. "schedule" is
// the only action that puts anything on eBay, and it always carries a send
// time at least a day ahead (lib/ebay/newsletter-core.ts).

import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { createDraft, saveDraft, scheduleNewsletter, cancelNewsletter, problemsFor } from "@/lib/ebay/newsletters";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: "Bad request" }, { status: 400 });
  }
  const id = typeof body.id === "string" ? body.id : "";

  try {
    switch (body.action) {
      case "create": {
        const row = await createDraft(String(body.type ?? ""), typeof body.haulSlug === "string" ? body.haulSlug : null);
        return NextResponse.json({ ok: true, id: row.id });
      }
      case "save": {
        const row = await saveDraft(id, {
          subject: typeof body.subject === "string" ? body.subject : undefined,
          message: typeof body.message === "string" ? body.message : undefined,
          audienceCodes: Array.isArray(body.audienceCodes) ? (body.audienceCodes as string[]) : undefined,
          itemIds: Array.isArray(body.itemIds) ? (body.itemIds as string[]) : undefined,
          categoryId: body.categoryId === undefined ? undefined : (body.categoryId as string | null),
          scheduleAt: body.scheduleAt === undefined ? undefined : (body.scheduleAt as string | null),
        });
        return NextResponse.json({ ok: true, problems: await problemsFor(row) });
      }
      case "schedule": {
        const { row, problems } = await scheduleNewsletter(id);
        return NextResponse.json({ ok: problems.length === 0, status: row.status, problems, error: problems[0]?.text });
      }
      case "cancel": {
        const row = await cancelNewsletter(id);
        return NextResponse.json({ ok: row.status === "draft", status: row.status, error: row.lastError ?? undefined });
      }
      default:
        return NextResponse.json({ ok: false, error: "Unknown action" }, { status: 400 });
    }
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 400 });
  }
}
