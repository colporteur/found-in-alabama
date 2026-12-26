// New Arrivals on The Ephemeral State — the newest TES listings, newest
// first (Dec 2026). Not a store category: this static route sits beside
// /shop/[category]. Same rule as Found in Alabama's page (relists of
// older stock are left out), limited to TES categories.

import type { Metadata } from "next";
import Link from "next/link";
import ShelfMemory from "@/components/shop/ShelfMemory";
import {
  getNewArrivals,
  NEW_ARRIVALS_LIMIT,
  NEW_ARRIVALS_NAME,
} from "@/lib/ebay/storefront";
import TesItemCard from "@/components/tes/TesItemCard";
import { getTesDiscountPercent } from "@/lib/tes/discount";
import { tesHome } from "@/lib/tes/host";

// ISR like the category grids; lib/storefront-cache.ts purges everything
// under /tes when a listing sells, ends or is repriced.
export const revalidate = 600;

export const metadata: Metadata = {
  title: `${NEW_ARRIVALS_NAME} — The Ephemeral State`,
  description:
    "The newest paper in the cases at The Ephemeral State — postcards, photographs, letters, documents and other ephemera, freshly listed. Buy direct, shipped from Alabama.",
  alternates: { canonical: "/shop/new-arrivals" },
};

export default async function TesNewArrivalsPage() {
  const [items, flatPct] = await Promise.all([
    getNewArrivals(NEW_ARRIVALS_LIMIT, { site: "tes" }),
    getTesDiscountPercent(),
  ]);

  return (
    <section className="container-content py-12">
      <ShelfMemory name="New Arrivals" />
      <Link href={tesHome()} className="text-sm text-tes-ink/60 hover:text-tes-ink">
        ← All categories
      </Link>
      <h1 className="font-typewriter text-3xl md:text-5xl leading-tight mt-3 mb-2">
        {NEW_ARRIVALS_NAME}
      </h1>
      <p className="text-tes-ink/70 mb-8">
        {items.length === 0
          ? "Fresh paper lands here as soon as it is listed."
          : `The ${items.length === 1 ? "newest piece" : `${items.length} newest pieces`} in the cases, most recent first.`}
      </p>

      {items.length === 0 ? (
        <p className="text-tes-ink/60 italic">Nothing new right now — check back soon.</p>
      ) : (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
          {items.map((item) => (
            <TesItemCard key={item.itemId} item={item} flatDiscountPercent={flatPct} />
          ))}
        </div>
      )}
    </section>
  );
}
