// Revelry & Reverence home: the shelves.

import Link from "next/link";
import { getNewArrivals } from "@/lib/ebay/storefront";
import { getRnrShelves, type RnrShelf } from "@/lib/rnr/storefront";
import RnrItemCard from "@/components/rnr/RnrItemCard";
import { rnrPrefix } from "@/lib/rnr/host";
import { SITES } from "@/lib/sites";

// Cached like the other two stores' pages (ISR, purged on sales by
// lib/storefront-cache.ts). Before launch the layout's admin check reads
// the session on every request, which keeps these pages uncached.
export const revalidate = 600;

export default async function RnrHomePage() {
  const [shelves, newest] = await Promise.all([
    getRnrShelves(),
    // A few spare, so the row can prefer pieces that have a photo.
    getNewArrivals(12, { site: "rnr" }),
  ]);
  const newArrivals = newest
    .filter((i) => i.imageUrl)
    .concat(newest.filter((i) => !i.imageUrl))
    .slice(0, 4);
  const total = shelves.filter((s) => !s.linkOnly).reduce((n, s) => n + s.count, 0);

  return (
    <>
    <section className="container-content py-10">
      <h1 id="shelves" className="font-display uppercase text-3xl md:text-5xl leading-tight mb-2 scroll-mt-6">
        The shelves
      </h1>
      <p className="text-rnr-ink/70 max-w-prose mb-8">
        {total.toLocaleString()} records, discs, books and church things in stock, shipped from
        Lineville, Alabama.
      </p>

      {shelves.length === 0 ? (
        <p className="text-rnr-ink/60 italic">Nothing on the shelves yet.</p>
      ) : (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
          {shelves.map((s) => (
            <ShelfCard key={s.categoryId} shelf={s} />
          ))}
        </div>
      )}
    </section>

    {/* New Arrivals — the newest listings the store shows (Dec 2026). One
        row under the shelves; the full list is /shop/new-arrivals. */}
    {newArrivals.length > 0 && (
      <section className="container-content pb-12">
        <div className="flex flex-wrap items-baseline justify-between gap-3 mb-5">
          <h2 className="font-display uppercase text-2xl md:text-4xl leading-tight">New arrivals</h2>
          <Link
            href={`${rnrPrefix()}/shop/new-arrivals`}
            className="text-sm font-display uppercase tracking-wide hover:underline underline-offset-4 decoration-rnr-yellow decoration-4"
          >
            All new arrivals →
          </Link>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {newArrivals.map((item) => (
            <RnrItemCard key={item.itemId} item={item} />
          ))}
        </div>
      </section>
    )}
    </>
  );
}

function ShelfCard({ shelf }: { shelf: RnrShelf }) {
  const inner = (
    <>
      {shelf.imageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={shelf.imageUrl} alt="" loading="lazy" className="w-full aspect-square object-cover" />
      ) : (
        <div className="w-full aspect-square bg-rnr-yellow/20" />
      )}
      <div className="p-3 bg-rnr-yellow group-hover:bg-rnr-yellow-dark transition-colors">
        <p className="font-display uppercase text-lg leading-tight">{shelf.name}</p>
        <p className="text-xs text-rnr-ink/70">
          {shelf.count.toLocaleString()} in stock
          {shelf.linkOnly ? ` · at ${SITES[shelf.home].name} ↗` : ""}
        </p>
      </div>
    </>
  );
  const cls = "group block border-2 border-rnr-ink rounded-lg overflow-hidden bg-white";
  // A link-only shelf is stocked on its home site, so the card leaves R&R.
  return shelf.linkOnly && shelf.href ? (
    <a href={shelf.href} className={cls}>
      {inner}
    </a>
  ) : (
    <Link href={`${rnrPrefix()}/shop/${shelf.slug}`} className={cls}>
      {inner}
    </Link>
  );
}
