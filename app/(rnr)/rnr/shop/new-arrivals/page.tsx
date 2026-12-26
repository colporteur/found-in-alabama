// New Arrivals on Revelry & Reverence — the newest listings the store
// shows, newest first (Dec 2026). Not a shelf: this static route sits
// beside /shop/[shelf]. Same rule as Found in Alabama's page (relists of
// older stock are left out), limited to what R&R shows.

import type { Metadata } from "next";
import Link from "next/link";
import ShelfMemory from "@/components/shop/ShelfMemory";
import {
  getNewArrivals,
  NEW_ARRIVALS_LIMIT,
  NEW_ARRIVALS_NAME,
} from "@/lib/ebay/storefront";
import { rnrHome } from "@/lib/rnr/host";
import { SITES } from "@/lib/sites";
import RnrItemCard from "@/components/rnr/RnrItemCard";

// ISR like the shelves; lib/storefront-cache.ts purges everything under
// /rnr when a listing sells, ends or is repriced.
export const revalidate = 600;

export const metadata: Metadata = {
  title: NEW_ARRIVALS_NAME,
  description: `The newest records, discs, books and church things on the shelves at ${SITES.rnr.name}, freshly listed and shipped from Alabama.`,
  alternates: { canonical: "/shop/new-arrivals" },
};

export default async function RnrNewArrivalsPage() {
  const items = await getNewArrivals(NEW_ARRIVALS_LIMIT, { site: "rnr" });

  return (
    <section className="container-content py-10">
      <ShelfMemory name="New Arrivals" />
      <Link href={rnrHome()} className="text-sm text-rnr-ink/60 hover:text-rnr-ink">
        ← All shelves
      </Link>
      <h1 className="font-display uppercase text-3xl md:text-5xl leading-tight mt-3 mb-2">
        {NEW_ARRIVALS_NAME}
      </h1>
      <p className="text-rnr-ink/70 mb-6">
        {items.length === 0
          ? "New finds land here as soon as they are listed."
          : `The ${items.length === 1 ? "newest piece" : `${items.length} newest`} on the shelves, most recent first.`}
      </p>

      {items.length === 0 ? (
        <p className="text-rnr-ink/60 italic">Nothing new right now. Check back soon.</p>
      ) : (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
          {items.map((item) => (
            <RnrItemCard key={item.itemId} item={item} />
          ))}
        </div>
      )}
    </section>
  );
}
