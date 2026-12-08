// POST /api/admin/rnr/religious
// Body: { itemId: string, value: true | false | null, source?: "manual" | "backfill" }
//
// Sets the per-item religious flag (registry_items.is_religious) for the
// item behind one eBay listing. true puts the item in Revelry & Reverence
// whatever its category; false records that Todd looked and said no, so it
// is not suggested again; null clears the decision.

import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { auth } from "@/auth";
import { db } from "@/db";
import { registryItems } from "@/db/schema";

export const runtime = "nodejs";

interface Body {
  itemId?: string;
  value?: boolean | null;
  source?: string;
}

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  let body: Body;
  try {
    body = (await req.json()) as Body;
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON" }, { status: 400 });
  }

  const itemId = String(body.itemId ?? "").trim();
  if (!/^\d{9,15}$/.test(itemId)) {
    return NextResponse.json({ ok: false, error: "itemId must be an eBay item number" }, { status: 400 });
  }
  const value = body.value;
  if (value !== true && value !== false && value !== null) {
    return NextResponse.json({ ok: false, error: "value must be true, false or null" }, { status: 400 });
  }
  const source = body.source === "backfill" ? "backfill" : "manual";

  try {
    const updated = await db
      .update(registryItems)
      .set({
        isReligious: value,
        religiousSource: value === null ? null : source,
        updatedAt: new Date(),
      })
      .where(eq(registryItems.primaryEbayItemId, itemId))
      .returning({ id: registryItems.id, title: registryItems.title });
    if (updated.length === 0) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "No registry record for that listing yet. The registry sync runs hourly; try again after it has picked the listing up.",
        },
        { status: 404 }
      );
    }
    return NextResponse.json({ ok: true, title: updated[0].title });
  } catch (err) {
    return NextResponse.json({ ok: false, error: (err as Error).message }, { status: 500 });
  }
}
