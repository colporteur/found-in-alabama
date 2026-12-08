// POST /api/admin/rnr/move-section
// Body: { itemId: string, section: "hymnals" | "bibles" | "church-cookbooks" }
//
// Moves one live eBay listing into one of the new store categories. Calls
// eBay's ReviseItem (store categories only), then updates the cached
// listing row. One listing per request, so the page can show progress and
// one failure does not stop the rest.

import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { auth } from "@/auth";
import { db } from "@/db";
import { ebayListings, ebayStoreCategories, ebaySyncLog } from "@/db/schema";
import { reviseStoreCategories } from "@/lib/ebay/calls";
import { movedCategories, SECTION_NAMES, SECTION_PARENT_NAME, type ProposedSection } from "@/lib/rnr/religious";

export const runtime = "nodejs";
export const maxDuration = 30;

interface Body {
  itemId?: string;
  section?: string;
}

const decode = (s: string) => s.replace(/&amp;/g, "&").replace(/&#0?39;|&apos;/g, "'").trim();

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  const body: Body = await req.json().catch(() => ({}));
  const itemId = String(body.itemId ?? "").trim();
  const section = body.section as ProposedSection;
  if (!/^\d{9,15}$/.test(itemId)) {
    return NextResponse.json({ ok: false, error: "itemId must be an eBay item number" }, { status: 400 });
  }
  if (!(section in SECTION_NAMES)) {
    return NextResponse.json({ ok: false, error: "Unknown section" }, { status: 400 });
  }

  const start = Date.now();
  try {
    const cats = await db
      .select({ categoryId: ebayStoreCategories.categoryId, name: ebayStoreCategories.name })
      .from(ebayStoreCategories);
    const sectionId = cats.find((c) => decode(c.name) === SECTION_NAMES[section])?.categoryId;
    if (!sectionId) {
      return NextResponse.json(
        { ok: false, error: `No "${SECTION_NAMES[section]}" store category yet. Create it on eBay, then re-sync categories.` },
        { status: 400 }
      );
    }
    const genericId = cats.find((c) => decode(c.name) === SECTION_PARENT_NAME[section])?.categoryId ?? null;

    const [listing] = await db
      .select({
        itemId: ebayListings.itemId,
        c1: ebayListings.storeCategory1Id,
        c2: ebayListings.storeCategory2Id,
        quantity: ebayListings.quantity,
      })
      .from(ebayListings)
      .where(eq(ebayListings.itemId, itemId))
      .limit(1);
    if (!listing) {
      return NextResponse.json({ ok: false, error: "Listing not found in the eBay mirror" }, { status: 404 });
    }
    if (listing.c1 === sectionId || listing.c2 === sectionId) {
      return NextResponse.json({ ok: true, already: true });
    }

    const { cat1, cat2 } = movedCategories([listing.c1, listing.c2], sectionId, genericId);
    await reviseStoreCategories(itemId, cat1, cat2);

    await db
      .update(ebayListings)
      .set({ storeCategory1Id: cat1, storeCategory2Id: cat2, lastSyncedAt: new Date() })
      .where(eq(ebayListings.itemId, itemId));

    await db.insert(ebaySyncLog).values({
      action: "revise-item",
      itemId,
      success: true,
      details: { source: "rnr-move-section", section, from: [listing.c1, listing.c2], cat1Id: cat1, cat2Id: cat2 },
      startedAt: new Date(start),
      endedAt: new Date(),
    });

    return NextResponse.json({ ok: true, cat1, cat2 });
  } catch (err) {
    const message = (err as Error).message;
    await db
      .insert(ebaySyncLog)
      .values({
        action: "revise-item",
        itemId,
        success: false,
        errorMessage: message,
        details: { source: "rnr-move-section", section },
        startedAt: new Date(start),
        endedAt: new Date(),
      })
      .catch(() => {});
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
