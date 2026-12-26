// "Already sold" at the bottom of a category, and the jump link to it at the
// top. Date only: no price and no marketplace. Not links, since the product
// pages are gone.

import type { SiteKey } from "@/lib/sites";
import type { SoldList, SoldPiece } from "@/lib/shop/sold";

const LOOK: Record<SiteKey, { heading: string; muted: string; card: string; badge: string; jump: string }> = {
  fia: { heading: "font-marker", muted: "text-brand-ink/70", card: "border border-brand-ink/15", badge: "bg-brand-ink text-white", jump: "text-brand-ink" },
  tes: { heading: "font-typewriter", muted: "text-tes-ink/70", card: "border border-tes-ink/15", badge: "bg-tes-ink text-tes-cream", jump: "text-tes-ink" },
  rnr: { heading: "font-display uppercase", muted: "text-rnr-ink/70", card: "border-2 border-rnr-ink/15", badge: "bg-rnr-ink text-white", jump: "text-rnr-ink" },
};

/** Shown before "Show older" is opened. */
const FIRST = 24;

export function SoldJump({ site, sold }: { site: SiteKey; sold: SoldList }) {
  if (!sold.total) return null;
  return (
    <a href="#sold" className={`${LOOK[site].jump} underline underline-offset-2 whitespace-nowrap`}>
      See {sold.total.toLocaleString("en-US")} already sold ↓
    </a>
  );
}

function Grid({ items, site }: { items: SoldPiece[]; site: SiteKey }) {
  const look = LOOK[site];
  return (
    <ul className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
      {items.map((p) => (
        <li key={p.id} className={`${look.card} rounded-lg overflow-hidden bg-white`}>
          <div className="relative">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={p.imageUrl} alt="" loading="lazy" className="w-full aspect-square object-cover" />
            <span className={`absolute top-2 left-2 ${look.badge} text-xs font-medium px-2 py-1 rounded shadow-sm`}>{p.label}</span>
          </div>
          <p className="p-3 text-sm font-medium leading-tight">{p.title}</p>
        </li>
      ))}
    </ul>
  );
}

export default function SoldSection({ site, sold }: { site: SiteKey; sold: SoldList }) {
  if (!sold.items.length) return null;
  const look = LOOK[site], first = sold.items.slice(0, FIRST), rest = sold.items.slice(FIRST);
  return (
    <section id="sold" aria-labelledby="sold-heading" className="mt-16 scroll-mt-6">
      <h2 id="sold-heading" className={`${look.heading} text-2xl md:text-4xl leading-tight mb-2`}>Already sold</h2>
      <p className={`${look.muted} mb-8`}>These have found new homes, but they&rsquo;re still fun to look at.</p>
      <Grid items={first} site={site} />
      {rest.length > 0 && (
        <details className="mt-6">
          <summary className={`${look.jump} cursor-pointer underline underline-offset-2 mb-6`}>Show {rest.length} more sold pieces</summary>
          <Grid items={rest} site={site} />
        </details>
      )}
    </section>
  );
}
