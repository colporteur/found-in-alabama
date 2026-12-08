// Revelry & Reverence home: the shelves.

import Link from "next/link";
import { getRnrShelves, type RnrShelf } from "@/lib/rnr/storefront";
import { rnrPrefix } from "@/lib/rnr/host";
import { SITES } from "@/lib/sites";

// Cached like the other two stores' pages (ISR, purged on sales by
// lib/storefront-cache.ts). Before launch the layout's admin check reads
// the session on every request, which keeps these pages uncached.
export const revalidate = 600;

export default async function RnrHomePage() {
  const shelves = await getRnrShelves();
  const total = shelves.filter((s) => !s.linkOnly).reduce((n, s) => n + s.count, 0);

  return (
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
