// Revelry & Reverence product page. Same data and pricing as the FIA
// product page (lib/fia/item-detail: FIA price, weight-based shipping
// estimate, description, links to the same item elsewhere), limited to
// listings that are part of the R&R store. Items over the weight/size cap
// are eBay-only: no Add to cart.
//
// The canonical URL is the item's home store (lib/rnr/canonical): a sheet
// music page here points at The Ephemeral State.

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getFiaItemDetail } from "@/lib/fia/item-detail";
import { sanitizeListingHtml, plainTextFromHtml } from "@/lib/tes/sanitize";
import { largeEbayImage } from "@/lib/tes/images";
import { serviceLabel } from "@/lib/fia/shipping";
import { isRnrItem } from "@/lib/rnr/storefront";
import { rnrHome } from "@/lib/rnr/host";
import { itemCanonical } from "@/lib/rnr/canonical";
import { itemDetailRows } from "@/lib/rnr/specifics";
import { SITES } from "@/lib/sites";
import ItemGallery from "@/components/tes/ItemGallery";
import BackLinks from "@/components/shop/BackLinks";
import { itemShelf } from "@/lib/shop/item-shelf";
import { getSceneView } from "@/lib/scenes/view";
import RnrAddToCartButton from "@/components/rnr/RnrAddToCartButton";

// Cached like the other two stores' pages (ISR, purged on sales by
// lib/storefront-cache.ts). Before launch the layout's admin check reads
// the session on every request, which keeps these pages uncached.
export const revalidate = 600;

const fmt = (n: number) => `$${n.toFixed(2)}`;

async function load(itemId: string) {
  const [item, inStore] = await Promise.all([getFiaItemDetail(itemId), isRnrItem(itemId)]);
  return item && inStore ? item : null;
}

export async function generateMetadata({ params }: { params: { itemId: string } }): Promise<Metadata> {
  const item = await load(params.itemId);
  if (!item) return { title: "Not found" };
  const description = item.descriptionHtml
    ? plainTextFromHtml(item.descriptionHtml, 160)
    : `${item.title} — from ${SITES.rnr.name}.`;
  return {
    title: item.title,
    description,
    alternates: { canonical: await itemCanonical(item.itemId, "rnr") },
    openGraph: {
      title: item.title,
      description,
      ...(item.images[0] ? { images: [{ url: largeEbayImage(item.images[0]) }] } : {}),
    },
  };
}

export default async function RnrItemPage({ params }: { params: { itemId: string } }) {
  const item = await load(params.itemId);
  if (!item) notFound();
  const [scene, shelf] = await Promise.all([
    getSceneView(item.itemId), // null when switched off
    itemShelf(item.itemId, "rnr"),
  ]);

  const est = item.shippingEstimate;
  // Artist, label, speed, author... from the eBay listing, when fetched.
  const details = await itemDetailRows(item.itemId);
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: item.title,
    ...(item.images.length > 0 ? { image: item.images.map(largeEbayImage) } : {}),
    ...(item.sku ? { sku: item.sku } : {}),
    description: item.descriptionHtml ? plainTextFromHtml(item.descriptionHtml, 500) : item.title,
    offers: {
      "@type": "Offer",
      priceCurrency: "USD",
      price: item.price.toFixed(2),
      availability: "https://schema.org/InStock",
      itemCondition: "https://schema.org/UsedCondition",
      url: `${SITES.rnr.url}/item/${item.itemId}`,
    },
  };

  const elsewhere = [{ label: "eBay", url: item.ebayUrl }, ...item.otherMarketplaces];

  return (
    <section className="container-content py-10">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <BackLinks itemId={item.itemId} shelf={shelf} allHref={rnrHome()} allLabel="All shelves" className="text-sm text-rnr-ink/60 hover:text-rnr-ink" />

      <div className="grid gap-8 lg:grid-cols-[1fr_380px] items-start mt-4">
        <ItemGallery images={item.images} title={item.title} theme="fia" scene={scene} />

        <aside className="bg-white rounded-xl border-2 border-rnr-ink p-6 space-y-4 lg:sticky lg:top-6">
          <h1 className="font-display text-2xl leading-snug">{item.title}</h1>

          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span className="font-display text-3xl">{fmt(item.price)}</span>
            {item.discountPercent > 0 && (
              <>
                <span className="text-rnr-ink/50">
                  eBay price <span className="line-through">{fmt(item.listPrice)}</span>
                </span>
                <span className="text-sm text-red-700 font-medium">
                  {Math.round(item.discountPercent)}% off
                  {item.saleEndsAt
                    ? ` thru ${new Date(item.saleEndsAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}`
                    : " buying direct"}
                </span>
              </>
            )}
          </div>

          {item.directSale ? (
            <>
              <RnrAddToCartButton
                itemId={item.itemId}
                title={item.title}
                price={item.price}
                imageUrl={item.images[0] ?? null}
                shipClass={item.ship.shipClass}
                maxQuantity={item.quantity}
              />
              {est.ok && (
                <p className="text-sm text-rnr-ink/70 leading-snug">
                  {est.free ? (
                    <>Ships free by {serviceLabel(est.service)}.</>
                  ) : (
                    <>
                      Ships by {serviceLabel(est.service)} for <strong>{fmt(est.shipping)}</strong>
                      {item.ship.weightOz == null ? " (estimated)" : ""}.
                    </>
                  )}{" "}
                  Combined shipping on multiple items.
                  {item.settings.freeAt > 0 && !est.free && <> Free on orders of {fmt(item.settings.freeAt)}+.</>}
                </p>
              )}
              <p className="text-xs text-rnr-ink/50 leading-snug">
                Secure checkout by Stripe. Ships from Lineville, Alabama, usually within one business day.
              </p>
            </>
          ) : (
            <div className="rounded-md bg-rnr-paper border border-rnr-ink/15 p-4 text-sm leading-snug">
              <p className="mb-3">
                This piece is too {item.directSaleReason === "too_big" ? "large" : "heavy"} to ship from our site.
                Buy it on eBay, where shipping is calculated for your address.
              </p>
              <a
                href={item.ebayUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="block text-center px-4 py-3 rounded-md bg-rnr-ink text-white font-medium hover:opacity-90"
              >
                Buy on eBay →
              </a>
            </div>
          )}

          {item.quantity > 1 && <p className="text-xs text-rnr-ink/50">{item.quantity} available.</p>}

          <div className="border-t border-rnr-ink/10 pt-4">
            <p className="text-xs uppercase tracking-wider text-rnr-ink/60 mb-2">
              {item.directSale ? "Prefer a marketplace? Also on" : "Also on"}
            </p>
            <div className="flex flex-wrap gap-2">
              {elsewhere.map((m) => (
                <a
                  key={m.label}
                  href={m.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-sm px-3 py-1.5 rounded-md bg-rnr-paper hover:bg-rnr-yellow/40 border border-rnr-ink/15"
                >
                  {m.label} ↗
                </a>
              ))}
            </div>
          </div>
        </aside>
      </div>

      {details.length > 0 && (
        <div className="mt-10 max-w-3xl">
          <h2 className="font-display uppercase text-2xl mb-4">Details</h2>
          <dl className="bg-white rounded-xl border border-rnr-ink/15 p-6 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-[15px]">
            {details.map((d) => (
              <div key={d.label} className="contents">
                <dt className="text-rnr-ink/60">{d.label}</dt>
                <dd className="text-rnr-ink/90">{d.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}

      {item.descriptionHtml && (
        <div className="mt-10 max-w-3xl">
          <h2 className="font-display uppercase text-2xl mb-4">About this piece</h2>
          <div
            className="bg-white rounded-xl border border-rnr-ink/15 p-6 overflow-x-auto text-[15px] text-rnr-ink/85 leading-relaxed space-y-2 [&_p]:mb-3 [&_img]:max-w-full [&_img]:h-auto [&_table]:max-w-full [&_a]:underline [&_h1]:text-xl [&_h2]:text-lg [&_h3]:text-base"
            dangerouslySetInnerHTML={{ __html: sanitizeListingHtml(item.descriptionHtml) }}
          />
        </div>
      )}
    </section>
  );
}
