// One Revelry & Reverence shelf (or one subcategory of a shelf).
// A link-only shelf is stocked on its home site, so this page sends the
// shopper there instead of showing items.

import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import ShelfMemory from "@/components/shop/ShelfMemory";
import SoldSection, { SoldJump } from "@/components/shop/SoldSection";
import { getSoldItems } from "@/lib/shop/sold";
import { getCategoryItems } from "@/lib/ebay/storefront";
import { resolveRnrShelf } from "@/lib/rnr/storefront";
import { rnrHome, rnrPrefix } from "@/lib/rnr/host";
import { SITES } from "@/lib/sites";
import RnrItemCard from "@/components/rnr/RnrItemCard";

// Cached like the other two stores' pages (ISR, purged on sales by
// lib/storefront-cache.ts). Before launch the layout's admin check reads
// the session on every request, which keeps these pages uncached.
export const revalidate = 600;

export async function generateMetadata({ params }: { params: { shelf: string } }): Promise<Metadata> {
  const found = await resolveRnrShelf(params.shelf);
  if (!found) return { title: "Shelf not found" };
  return {
    title: found.category.name,
    description: `${found.category.count} ${found.category.name.toLowerCase()} in stock at ${SITES.rnr.name}, shipped from Alabama.`,
    alternates: { canonical: `/shop/${params.shelf}` },
  };
}

export default async function RnrShelfPage({ params }: { params: { shelf: string } }) {
  const found = await resolveRnrShelf(params.shelf);
  if (!found) notFound();
  const { shelf, child, category } = found;
  if (shelf.linkOnly) redirect(shelf.href ?? SITES[shelf.home].url);

  const [items, sold] = await Promise.all([
    getCategoryItems(category),
    getSoldItems(category.categoryIds ?? [category.categoryId]),
  ]);
  const prefix = rnrPrefix();

  return (
    <section className="container-content py-10">
      <ShelfMemory name={category.name} />
      <Link href={child ? `${prefix}/shop/${shelf.slug}` : rnrHome()} className="text-sm text-rnr-ink/60 hover:text-rnr-ink">
        ← {child ? shelf.name : "All shelves"}
      </Link>
      <h1 className="font-display uppercase text-3xl md:text-5xl leading-tight mt-3 mb-2">{category.name}</h1>
      <p className="text-rnr-ink/70 mb-6">
        {category.count.toLocaleString()} in stock
        {items.length < category.count ? `, showing the newest ${items.length}` : ""}.{" "}
        <SoldJump site="rnr" sold={sold} />
      </p>

      {!child && shelf.children.length > 0 && (
        <nav aria-label={`${shelf.name} sections`} className="flex flex-wrap gap-2 mb-8">
          {shelf.children.map((c) => (
            <Link
              key={c.categoryId}
              href={`${prefix}/shop/${c.slug}`}
              className="rounded-full border-2 border-rnr-ink px-3 py-1 text-sm hover:bg-rnr-yellow"
            >
              {c.name} ({c.count})
            </Link>
          ))}
        </nav>
      )}

      {items.length === 0 ? (
        <p className="text-rnr-ink/60 italic">Nothing in stock here right now.</p>
      ) : (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
          {items.map((item) => (
            <RnrItemCard key={item.itemId} item={item} />
          ))}
        </div>
      )}

      <SoldSection site="rnr" sold={sold} />
    </section>
  );
}
