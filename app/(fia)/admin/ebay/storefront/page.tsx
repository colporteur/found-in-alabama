// eBay storefront kit — everything for the "Alabama Collects" store page in
// one place: images at eBay's sizes, text to paste, where each goes, and a
// list of real new finds for the featured row. Nothing here changes eBay;
// each piece is uploaded or pasted by hand in Seller Hub.

import Link from "next/link";
import { auth } from "@/auth";
import { redirect } from "next/navigation";
import { getNewArrivals } from "@/lib/ebay/storefront";
import { KIT_DIR, KIT_STEPS, KIT_EXTRAS, BILLBOARD_LINE, EDIT_STORE_URL, type KitImage } from "@/lib/ebay/storefront-kit";
import { CopyButton, DoneTick } from "./KitClient";

export const dynamic = "force-dynamic";

const STORE_URL = "https://www.ebay.com/str/yellowhammeryields";

function KitImageCard({ img }: { img: KitImage }) {
  const src = `${KIT_DIR}/${img.file}`;
  return (
    <div className="border border-brand-ink/15 rounded-lg p-3 bg-white w-56">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt={img.file} className="w-full h-auto border border-brand-ink/10" />
      <p className="text-xs text-brand-ink/60 mt-2">{img.size}</p>
      {img.brand && <p className="text-xs text-brand-ink/60">{img.brand}</p>}
      {img.category && (
        <p className="text-sm mt-1">
          <span className="text-brand-ink/50">Category:</span> {img.category}
        </p>
      )}
      <a
        href={src}
        download={img.file}
        className="inline-block mt-2 text-xs font-medium px-3 py-1.5 rounded bg-brand-ink text-white hover:bg-brand-ink/85"
      >
        Download
      </a>
    </div>
  );
}

export default async function EbayStorefrontKitPage() {
  const session = await auth();
  if (!session?.user) redirect("/api/auth/signin");

  // Real new finds: newest first-time listings, Nifty recreates left out.
  const fresh = await getNewArrivals(12);

  return (
    <section className="container-content py-12">
      <div className="flex flex-wrap items-baseline justify-between gap-3 mb-3">
        <div>
          <p className="text-xs uppercase tracking-wider text-brand-earth mb-2">eBay tools · Storefront</p>
          <h1 className="font-marker text-3xl md:text-4xl">Storefront kit</h1>
        </div>
        <Link href="/admin/ebay" className="text-sm text-brand-ink/60 hover:text-brand-ink">
          ← eBay tools
        </Link>
      </div>

      <p className="text-brand-ink/70 mb-2 max-w-prose leading-relaxed">
        Everything for the Alabama Collects store page. eBay has no way to set
        these from here, so each piece is downloaded or copied and then added
        in the store editor. Changes there sit in a draft until you press
        Publish. The ticks are remembered in this browser only.
      </p>
      <p className="mb-8 text-sm">
        <a href={STORE_URL} target="_blank" rel="noopener noreferrer" className="underline">
          Open the store
        </a>{" "}
        ·{" "}
        <a href={EDIT_STORE_URL} target="_blank" rel="noopener noreferrer" className="underline">
          Open the store editor
        </a>
      </p>

      <div className="space-y-6">
        {KIT_STEPS.map((step, n) => (
          <div key={step.id} className="bg-brand-paper border border-brand-ink/15 rounded-lg p-5">
            <div className="flex flex-wrap items-baseline justify-between gap-3 mb-1">
              <h2 className="font-marker text-xl">
                {n + 1}. {step.title}
              </h2>
              <DoneTick id={step.id} />
            </div>
            <p className="text-sm text-brand-ink/70">{step.where}</p>
            {step.note && <p className="text-sm text-brand-ink/60 mt-1 max-w-prose">{step.note}</p>}

            {step.images && (
              <div className="flex flex-wrap gap-3 mt-4">
                {step.images.map((img) => (
                  <KitImageCard key={img.file} img={img} />
                ))}
              </div>
            )}

            {step.text && (
              <div className="mt-4 bg-white border border-brand-ink/15 rounded-lg p-4">
                <div className="flex items-center justify-between gap-3 mb-2">
                  <span className="text-xs text-brand-ink/50">{step.text.length} characters</span>
                  <CopyButton text={step.text} label="Copy the text" />
                </div>
                <p className="text-sm whitespace-pre-wrap leading-relaxed">{step.text}</p>
              </div>
            )}

            {step.id === "featured-listings" && (
              <div className="mt-4">
                {fresh.length === 0 ? (
                  <p className="text-sm text-brand-ink/50">No new finds to show right now.</p>
                ) : (
                  <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-3">
                    {fresh.map((it) => (
                      <div key={it.itemId} className="bg-white border border-brand-ink/15 rounded-lg p-2 text-xs">
                        {it.imageUrl && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={it.imageUrl} alt="" className="w-full aspect-square object-cover mb-2" />
                        )}
                        <a href={it.ebayUrl} target="_blank" rel="noopener noreferrer" className="hover:underline line-clamp-2">
                          {it.title}
                        </a>
                        <div className="flex items-center justify-between gap-2 mt-2">
                          <span className="text-brand-ink/60">{it.itemId}</span>
                          <CopyButton text={it.itemId} label="Copy #" />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        ))}
      </div>

      <h2 className="font-marker text-xl mt-10 mb-3">Also in the kit</h2>
      <div className="flex flex-wrap gap-3 mb-4">
        {KIT_EXTRAS.map((img) => (
          <KitImageCard key={img.file} img={img} />
        ))}
      </div>
      <div className="bg-white border border-brand-ink/15 rounded-lg p-4 max-w-prose flex items-center justify-between gap-3">
        <p className="text-sm">{BILLBOARD_LINE}</p>
        <CopyButton text={BILLBOARD_LINE} />
      </div>
    </section>
  );
}
