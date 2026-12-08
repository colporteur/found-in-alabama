// One item card on the Revelry & Reverence storefront.
//
// The card opens the on-site item page, where the buyer can add to cart
// or follow the link to the same listing on eBay.

import Link from "next/link";
import type { StorefrontItem } from "@/lib/ebay/storefront";
import { rnrPrefix } from "@/lib/rnr/host";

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
    <Link
      href={`${rnrPrefix()}/item/${item.itemId}`}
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
        </div>
      </div>
    </Link>
  );
}
