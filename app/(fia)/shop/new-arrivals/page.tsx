// New Arrivals — the newest listings across the whole store, newest
// first (Dec 2026). Not a store category: this static route sits beside
// /shop/[category] and takes the /shop/new-arrivals URL the Other bucket
// used to have (that bucket is now "Not Yet Sorted"). Relisted older
// stock is left out; see getNewArrivals in lib/ebay/storefront.ts.

import type { Metadata } from "next";
import Link from "next/link";
import ShelfMemory from "@/components/shop/ShelfMemory";
import {
  getNewArrivals,
  NEW_ARRIVALS_LIMIT,
  NEW_ARRIVALS_NAME,
} from "@/lib/ebay/storefront";
import StorefrontItemCard from "@/components/StorefrontItemCard";
import { getFiaDiscountPercent } from "@/lib/fia/settings";

// ISR like the category grids; lib/storefront-cache.ts purges everything
// under /shop when a listing sells, ends or is repriced.
export const revalidate = 600;

export const metadata: Metadata = {
  title: `${NEW_ARRIVALS_NAME} — Shop`,
  description:
    "The newest pieces on the shelves at Found in Alabama — estate finds, vintage, books, ephemera and small antiques, freshly listed. Buy direct, or on eBay and our other marketplaces.",
  alternates: { canonical: "/shop/new-arrivals" },
};

export default async function NewArrivalsPage() {
  const [items, flatPct] = await Promise.all([
    getNewArrivals(NEW_ARRIVALS_LIMIT),
    getFiaDiscountPercent(),
  ]);

  return (
    <section className="container-content py-12">
      <ShelfMemory name="New Arrivals" />
      <Link
        href="/shop"
        className="text-sm text-brand-ink/60 hover:text-brand-ink"
      >
        ← All categories
      </Link>
      <h1 className="font-marker text-3xl md:text-5xl leading-tight mt-3 mb-2">
        {NEW_ARRIVALS_NAME}
      </h1>
      <p className="text-brand-ink/70 mb-8">
        {items.length === 0
          ? "Fresh finds land here as soon as they are listed."
          : `The ${items.length === 1 ? "newest piece" : `${items.length} newest pieces`} on the shelves, most recent first.`}
      </p>

      {items.length === 0 ? (
        <p className="text-brand-ink/60 italic">
          Nothing new right now — check back soon.
        </p>
      ) : (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
          {items.map((item) => (
            <StorefrontItemCard key={item.itemId} item={item} flatPct={flatPct} />
          ))}
        </div>
      )}
    </section>
  );
}
