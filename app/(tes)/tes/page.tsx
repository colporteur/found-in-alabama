// The Ephemeral State home — hero, then two browse dimensions: the
// states (everything under "Found in Other States" plus the Alabama
// tree) and the ephemera types (everything else in the TES segment).

import type { Metadata } from "next";
import Link from "next/link";
import { getNewArrivals, getStorefrontCategoryTree } from "@/lib/ebay/storefront";
import TesItemCard from "@/components/tes/TesItemCard";
import { getTesDiscountPercent } from "@/lib/tes/discount";
import { tesPrefix } from "@/lib/tes/host";
import { CategoryGrid } from "@/components/tes/TesCategoryCards";
import FeaturedBar from "@/components/tes/FeaturedBar";
import PromoVideo from "@/components/PromoVideo";

// ISR: served from the cache for STOREFRONT_REVALIDATE_SECONDS (see
// lib/storefront-cache.ts); sold/ended/repriced items and category
// changes purge it on demand. Crawlers hit the CDN, not a function.
export const revalidate = 600;

export const metadata: Metadata = {
  title: "The Ephemeral State — Antique paper Americana, state by state",
  description:
    "Browse postcards, photographs, documents, and other paper survivors by state and by kind. Every piece has its own page and ships flat from our shop.",
  // Canonical always points at the real domain, so the /tes preview path
  // on foundinalabama.com never competes in search.
  alternates: { canonical: "/" },
};

export default async function TesHomePage() {
  const prefix = tesPrefix();
  const [groups, discountPct, newest] = await Promise.all([
    getStorefrontCategoryTree({ segment: "tes" }),
    getTesDiscountPercent(),
    // A few spare, so the row can prefer pieces that have a photo.
    getNewArrivals(12, { site: "tes" }),
  ]);
  const newArrivals = newest
    .filter((i) => i.imageUrl)
    .concat(newest.filter((i) => !i.imageUrl))
    .slice(0, 4);
  const states = groups.filter((g) => g.isState);
  const types = groups.filter((g) => !g.isState);
  const totalItems = groups.reduce(
    (sum, g) => sum + g.count + (g.categoryIds ? 0 : g.children.reduce((s, c) => s + c.count, 0)),
    0
  );

  return (
    <>
      <FeaturedBar />
      <section className="border-b border-tes-ink/10 bg-tes-kraft/15">
        {/* Copy + promo video (public/video/, added Nov 2026): side by
            side on desktop, video under the copy on phones. Muted +
            playsInline so it can autoplay. */}
        <div className="container-content py-14 md:py-20 grid gap-8 md:grid-cols-2 md:items-center">
          <div>
              <p className="text-xs uppercase tracking-[0.2em] text-tes-stamp mb-4">
                Antique paper Americana
              </p>
              <h1 className="font-typewriter text-4xl md:text-5xl leading-tight mb-5 max-w-3xl">
                Paper survivors, sorted by the state they came from.
              </h1>
              <p className="text-lg text-tes-ink/75 max-w-prose leading-relaxed">
                Postcards, photographs, letters, documents, and other ephemera.
                {totalItems > 0 && <br />}
                {totalItems > 0
                  ? `${totalItems.toLocaleString()} pieces in stock.`
                  : ""}
              </p>
              {discountPct > 0 && (
                <p className="mt-6 inline-block bg-tes-ink text-tes-cream font-typewriter text-sm md:text-base px-4 py-2 rounded-md shadow-sm">
                  Every piece is {discountPct}% below its eBay price — automatic,
                  no code needed.
                </p>
              )}
          </div>
          <PromoVideo
            src="/video/the-ephemeral-state-promo.mp4"
            poster="/video/the-ephemeral-state-promo-poster.jpg"
            label="The Ephemeral State promo: antique paper Americana, state by state"
            frameClassName="ring-1 ring-tes-ink/10 bg-tes-cream"
          />
        </div>
      </section>

      {/* New Arrivals — the newest TES listings (Dec 2026). One row under
          the hero; the full list is /shop/new-arrivals. */}
      {newArrivals.length > 0 && (
        <section className="container-content pt-12">
          <div className="flex items-baseline justify-between gap-3 mb-6">
            <h2 className="font-typewriter text-2xl md:text-3xl">New arrivals</h2>
            <Link
              href={`${prefix}/shop/new-arrivals`}
              className="text-sm text-tes-ink/60 hover:text-tes-ink underline underline-offset-4 decoration-tes-kraft"
            >
              All new arrivals →
            </Link>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            {newArrivals.map((item) => (
              <TesItemCard key={item.itemId} item={item} flatDiscountPercent={discountPct} />
            ))}
          </div>
        </section>
      )}

      {groups.length === 0 ? (
        <section className="container-content py-12">
          <div className="bg-white rounded-xl ring-1 ring-tes-ink/10 p-12 text-center">
            <p className="font-typewriter text-2xl text-tes-ink/40 mb-1">
              The cases are being filled.
            </p>
            <p className="text-sm text-tes-ink/60">
              Categories appear here once they&rsquo;re flagged for The
              Ephemeral State and stocked.
            </p>
          </div>
        </section>
      ) : (
        <>
          {states.length > 0 && (
            <section id="states" className="container-content py-12">
              <div className="flex items-baseline justify-between gap-3 mb-6">
                <h2 className="font-typewriter text-2xl md:text-3xl">
                  Browse the states
                </h2>
                <Link
                  href={`${prefix}/states`}
                  className="text-sm text-tes-ink/60 hover:text-tes-ink underline underline-offset-4 decoration-tes-kraft"
                >
                  All states →
                </Link>
              </div>
              <CategoryGrid groups={states} prefix={prefix} />
            </section>
          )}

          {types.length > 0 && (
            <section
              id="types"
              className="container-content py-12 border-t border-tes-ink/10"
            >
              <div className="flex items-baseline justify-between gap-3 mb-6">
                <h2 className="font-typewriter text-2xl md:text-3xl">
                  Browse by ephemera type
                </h2>
                <Link
                  href={`${prefix}/types`}
                  className="text-sm text-tes-ink/60 hover:text-tes-ink underline underline-offset-4 decoration-tes-kraft"
                >
                  All types →
                </Link>
              </div>
              <CategoryGrid groups={types} prefix={prefix} />
            </section>
          )}
        </>
      )}

      <section className="border-t border-tes-ink/10 bg-white">
        <div className="container-content py-12 md:flex md:items-center md:justify-between md:gap-8">
          <div className="max-w-prose">
            <h2 className="font-typewriter text-2xl md:text-3xl mb-2">
              Sitting on a collection?
            </h2>
            <p className="text-tes-ink/75 leading-relaxed">
              We buy ephemera in bulk — postcards, photographs, letters,
              documents, scrapbooks, whole boxes and albums — at wholesale
              prices, by mail from anywhere in the U.S.
            </p>
          </div>
          <Link
            href={`${prefix}/we-buy`}
            className="inline-block mt-5 md:mt-0 shrink-0 px-6 py-3 rounded-md bg-tes-ink text-tes-cream font-medium hover:bg-tes-ink/85 transition-colors"
          >
            Show us what you have →
          </Link>
        </div>
      </section>
    </>
  );
}
