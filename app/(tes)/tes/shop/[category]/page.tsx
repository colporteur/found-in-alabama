// One TES category's item grid.
// Resolves slugs against the "tes" segment only, so FIA-only categories
// 404 here even if their slug is guessed.

import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import ShelfMemory from "@/components/shop/ShelfMemory";
import SoldSection, { SoldJump } from "@/components/shop/SoldSection";
import { getSoldItems } from "@/lib/shop/sold";
import {
  getCategoryItems,
  resolveCategorySlug,
  getStorefrontCategories,
} from "@/lib/ebay/storefront";
import TesItemCard from "@/components/tes/TesItemCard";
import { getTesDiscountPercent } from "@/lib/tes/discount";
import { tesHome } from "@/lib/tes/host";

// ISR: served from the cache for STOREFRONT_REVALIDATE_SECONDS (see
// lib/storefront-cache.ts); sold/ended/repriced items and category
// changes purge it on demand. Crawlers hit the CDN, not a function.
export const revalidate = 600;

export async function generateMetadata({
  params,
}: {
  params: { category: string };
}): Promise<Metadata> {
  const cat = await resolveCategorySlug(params.category, { segment: "tes" });
  if (!cat) return { title: "Category not found" };
  return {
    title: `${cat.name} — The Ephemeral State`,
    description: `Browse ${cat.count} ${cat.name.toLowerCase()} pieces at The Ephemeral State. Buy direct, shipped from Alabama.`,
    // Canonical to the real domain (guards the /tes preview path).
    alternates: { canonical: `/shop/${params.category}` },
  };
}

export default async function TesCategoryPage({
  params,
}: {
  params: { category: string };
}) {
  const category = await resolveCategorySlug(params.category, {
    segment: "tes",
  });
  if (!category) notFound();

  const [items, flatPct, sold] = await Promise.all([
    getCategoryItems(category),
    getTesDiscountPercent(),
    getSoldItems(category.categoryIds ?? [category.categoryId]),
  ]);
  const children = category.categoryIds
    ? (await getStorefrontCategories({ segment: "tes" })).filter((c) => category.categoryIds!.includes(c.categoryId))
    : [];

  return (
    <section className="container-content py-12">
      <ShelfMemory name={category.name} />
      <Link
        href={tesHome()}
        className="text-sm text-tes-ink/60 hover:text-tes-ink"
      >
        ← All categories
      </Link>
      <h1 className="font-typewriter text-3xl md:text-5xl leading-tight mt-3 mb-2">
        {category.name}
      </h1>
      <p className="text-tes-ink/70 mb-8">
        {category.count} {category.count === 1 ? "piece" : "pieces"}.{" "}
        <SoldJump site="tes" sold={sold} />
      </p>

      {children.length > 0 && (
        <nav aria-label="Alabama categories" className="flex flex-wrap gap-2 mb-8">
          {children.map((child) => (
            <Link key={child.categoryId} href={`/shop/${child.slug}`}
              className="rounded-full bg-tes-kraft/15 px-3 py-2 text-sm hover:bg-tes-kraft/30">
              {child.name} ({child.count})
            </Link>
          ))}
        </nav>
      )}

      {items.length === 0 ? (
        <p className="text-tes-ink/60 italic">
          Nothing in stock here right now.
        </p>
      ) : (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
          {items.map((item) => (
            <TesItemCard
              key={item.itemId}
              item={item}
              flatDiscountPercent={flatPct}
            />
          ))}
        </div>
      )}

      <SoldSection site="tes" sold={sold} />
    </section>
  );
}
