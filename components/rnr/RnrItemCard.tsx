// One item card on the Revelry & Reverence storefront.
//
// Slice 1: the card opens the eBay listing. The on-site item page and the
// cart arrive with the next slice; this file is where the link changes.

import type { StorefrontItem } from "@/lib/ebay/storefront";

function formatPrice(p: string | null): string | null {
  if (!p) return null;
  const n = parseFloat(p);
  return Number.isFinite(n) ? `$${n.toFixed(2)}` : null;
}

const decode = (s: string) =>
  s.replace(/&amp;/g, "&").replace(/&#0?39;|&apos;/g, "'").replace(/&quot;/g, '"');

export default function RnrItemCard({ item }: { item: StorefrontItem }) {
  const price = formatPrice(item.price);
  const title = decode(item.title);
  return (
    <a
      href={item.ebayUrl}
      target="_blank"
      rel="noopener noreferrer"
      className="group border-2 border-rnr-ink/15 hover:border-rnr-ink rounded-lg overflow-hidden bg-white transition-colors flex flex-col"
    >
      {item.imageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={item.imageUrl} alt="" loading="lazy" className="w-full aspect-square object-cover" />
      ) : (
        <div className="w-full aspect-square bg-rnr-yellow/20 flex items-center justify-center">
          <span className="font-display uppercase text-rnr-ink/40 px-3 text-center leading-tight">
            {title.split(/\s+/).slice(0, 2).join(" ")}
          </span>
        </div>
      )}
      <div className="p-3 flex-1 flex flex-col">
        <p className="text-sm font-medium leading-tight line-clamp-3 mb-2 group-hover:underline decoration-rnr-yellow decoration-2 underline-offset-2">
          {title}
        </p>
        <div className="mt-auto flex items-baseline justify-between gap-2">
          {price && <span className="font-display text-lg leading-none">{price}</span>}
          <span className="text-[11px] text-rnr-ink/50">on eBay ↗</span>
        </div>
      </div>
    </a>
  );
}
