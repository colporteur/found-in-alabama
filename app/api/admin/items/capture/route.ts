// POST /api/admin/items/capture
//
// Authenticated by Bearer <api_key>. The Chrome extension scrapes the
// Nifty inventory React state and sends batches of items here. We upsert
// by Nifty id, derive haul slug from privateNotes (if it matches a known
// post), and update status/soldAt/soldOnMarketplace based on the per-
// platform metadata.
//
// Body shape (the extension constructs this):
//   {
//     filterMode: "listed" | "sold",
//     items: [
//       {
//         niftyId: string,
//         title: string,
//         status: "LISTED" | "SOLD" | string,
//         privateNotes?: string,
//         soldAt?: string,         // ISO date
//         skus?: string[],
//         heroImage?: string,
//         price?: string | number,
//         marketplaces: {
//           [name]: { externalId, status, pictureUrl?, price? }
//         }
//       }
//     ]
//   }

import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { items as itemsTable } from "@/db/schema";
import { bearerFromRequest, verifyApiKey } from "@/lib/api-keys";
import {
  buildMarketplaceUrl,
  buildMarketplaceUrls,
  detectSoldMarketplace,
  normalizeMarketplaceName,
  type MarketplaceMetadata,
} from "@/lib/marketplace-urls";
import { captureIsSold } from "@/lib/registry/sold-rule";
import { syncRegistryFromCapture, type CapturedListing } from "@/lib/registry/sync";
import { privateNotesToHaulSlug } from "@/lib/posts-slugs";
import { buildSlug } from "@/lib/items/slug";
import { recordSoldSync } from "@/lib/review/status";
import { eq, sql } from "drizzle-orm";

export const runtime = "nodejs";
export const maxDuration = 60;

type IncomingItem = {
  niftyId: string;
  title: string;
  status?: string;
  privateNotes?: string | null;
  soldAt?: string | null;
  skus?: string[];
  heroImage?: string | null;
  price?: string | number | null;
  marketplaces?: Record<string, MarketplaceMetadata>;
};

type CaptureRequest = {
  filterMode?: "listed" | "sold";
  items: IncomingItem[];
};

function normalizeTitle(t: string): string {
  return t.toLowerCase().trim().replace(/\s+/g, " ");
}

function parsePrice(v: string | number | null | undefined): string | null {
  if (v == null) return null;
  const n = typeof v === "number" ? v : parseFloat(v);
  if (!Number.isFinite(n)) return null;
  return n.toFixed(2);
}

export async function POST(req: NextRequest) {
  const token = bearerFromRequest(req);
  if (!token) {
    return NextResponse.json(
      { error: "Missing Authorization: Bearer <key> header" },
      { status: 401 }
    );
  }
  const key = await verifyApiKey(token);
  if (!key) {
    return NextResponse.json({ error: "Invalid API key" }, { status: 401 });
  }

  let payload: CaptureRequest;
  try {
    payload = (await req.json()) as CaptureRequest;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  if (!Array.isArray(payload.items)) {
    return NextResponse.json({ error: "items must be an array" }, { status: 400 });
  }

  let upserted = 0;
  let linkedToHaul = 0;
  let markedSold = 0;
  const errors: { niftyId?: string; error: string }[] = [];
  // Phase REG-1: per-venue listing ids + Nifty's own status, for the registry.
  const registryListings: CapturedListing[] = [];

  for (const incoming of payload.items) {
    try {
      if (!incoming.niftyId || !incoming.title) {
        errors.push({
          niftyId: incoming.niftyId,
          error: "niftyId and title are required",
        });
        continue;
      }
      const marketplaces = incoming.marketplaces ?? {};
      const niftySold =
        (incoming.status ?? "").toString().toUpperCase() === "SOLD";
      // Sold items stay under Nifty's Listed tab while the suspended Etsy
      // shop says Listed, so go by the marketplaces, not by the tab.
      const isSold = captureIsSold(incoming.status, marketplaces);
      const marketplaceUrls = buildMarketplaceUrls(marketplaces);
      const soldMarketplace = isSold ? detectSoldMarketplace(marketplaces) : null;
      const haulSlug = privateNotesToHaulSlug(incoming.privateNotes);

      // Slug lookup: if the existing row already has one, keep it
      // forever (URLs are permanent). Only generate a new slug when
      // we don't have one yet — covers new inserts AND back-fills any
      // pre-Phase-3A rows that are still slug-less.
      const [existing] = await db
        .select({ id: itemsTable.id, slug: itemsTable.slug })
        .from(itemsTable)
        .where(eq(itemsTable.niftyId, incoming.niftyId))
        .limit(1);
      const slug =
        existing?.slug ?? (await buildSlug(incoming.title, existing?.id));

      const values = {
        niftyId: incoming.niftyId,
        title: incoming.title,
        titleNormalized: normalizeTitle(incoming.title),
        slug,
        sku: incoming.skus?.[0] ?? null,
        status: isSold ? ("sold" as const) : ("active" as const),
        heroImage: incoming.heroImage ?? null,
        price: parsePrice(incoming.price),
        marketplaceUrls,
        haulPostSlug: haulSlug,
        soldAt:
          isSold && incoming.soldAt
            ? new Date(incoming.soldAt)
            : niftySold
            ? new Date()
            : null,
        soldOnMarketplace: soldMarketplace,
        capturedAt: new Date(),
        updatedAt: new Date(),
      };

      await db
        .insert(itemsTable)
        .values(values)
        .onConflictDoUpdate({
          target: itemsTable.niftyId,
          set: {
            title: values.title,
            titleNormalized: values.titleNormalized,
            // Slug uses COALESCE so we set it on rows that don't yet
            // have one but never overwrite an existing slug.
            slug: sql`COALESCE(${itemsTable.slug}, ${values.slug})`,
            sku: values.sku,
            status: values.status,
            heroImage: values.heroImage,
            price: values.price,
            marketplaceUrls: values.marketplaceUrls,
            haulPostSlug: values.haulPostSlug,
            // Only overwrite soldAt / soldOnMarketplace when the
            // incoming row reports SOLD. Don't blank them out on an
            // active-view sync of an item that was previously sold.
            // The Listed view has no sale date: keep any we already have.
            soldAt: values.soldAt ? values.soldAt : sql`${itemsTable.soldAt}`,
            soldOnMarketplace: isSold
              ? values.soldOnMarketplace
              : sql`${itemsTable.soldOnMarketplace}`,
            updatedAt: new Date(),
          },
        });

      upserted += 1;
      for (const [rawName, meta] of Object.entries(marketplaces)) {
        const key = normalizeMarketplaceName(rawName);
        if (!key || !meta?.externalId) continue;
        registryListings.push({
          niftyId: incoming.niftyId,
          marketplace: key,
          externalId: String(meta.externalId).trim(),
          status: meta.status ?? null,
          url: buildMarketplaceUrl(key, meta.externalId),
        });
      }
      if (haulSlug) linkedToHaul += 1;
      if (isSold) markedSold += 1;
    } catch (err) {
      errors.push({
        niftyId: incoming.niftyId,
        error: err instanceof Error ? err.message : "Unknown error",
      });
    }
  }

  // Keep the item registry current. Never fails the capture: the hook
  // swallows its own errors (e.g. before the REG-1 migration has run).
  const registry = await syncRegistryFromCapture(registryListings);

  // The Weekly Review shows when the Sold view was last read.
  if (payload.filterMode === "sold") await recordSoldSync(upserted);

  return NextResponse.json({
    registry,
    upserted,
    linkedToHaul,
    markedSold,
    errors,
    keyName: key.name,
    filterMode: payload.filterMode ?? null,
  });
}
