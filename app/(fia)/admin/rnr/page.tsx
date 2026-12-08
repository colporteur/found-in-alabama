// /admin/rnr — Revelry & Reverence shadow preview (Stage 1).
//
// What the third storefront WOULD contain, worked out from the "R&R"
// category flags and the per-item religious flag. Nothing public reads
// any of this yet. Three jobs on one page:
//   1. Counts: the store, each shelf, and where items live (home site).
//   2. Religious flag: suggestions to approve or decline, and the list of
//      items already flagged.
//   3. Proposal for the three new eBay store categories (Hymnals, Bibles,
//      Church Cookbooks): which listings would move, and from where.

import Link from "next/link";
import { getRnrPreview, siteShort } from "@/lib/rnr/preview";
import ReligiousReview from "./ReligiousReview";
import SectionMover from "./SectionMover";
import SpecificsFetcher from "./SpecificsFetcher";

export const dynamic = "force-dynamic";

export default async function RnrPreviewPage() {
  const p = await getRnrPreview();
  const t = p.totals;

  return (
    <section className="container-content py-12">
      <p className="text-xs uppercase tracking-wider text-brand-earth mb-2">
        Revelry &amp; Reverence · not live
      </p>
      <h1 className="font-marker text-3xl md:text-4xl mb-3">Store preview</h1>
      <p className="text-brand-ink/70 mb-8 max-w-prose">
        What the store would contain if it opened today. An item is in when
        one of its store categories carries the R&amp;R flag (set on{" "}
        <Link href="/admin/ebay/categories" className="underline">
          Store categories
        </Link>
        ), or when the item itself is flagged religious below. Nothing here
        changes a listing or shows on any public site.
      </p>

      {p.flaggedCategories === 0 && (
        <div className="mb-8 border-l-4 border-brand-yellow bg-white p-4 text-sm max-w-prose">
          No category carries the R&amp;R flag yet, so the store is empty
          apart from flagged items. Start on{" "}
          <Link href="/admin/ebay/categories" className="underline">
            Store categories
          </Link>
          : turn on R&amp;R for the record, CD, movie, sheet music and
          religion categories. Flag a parent and its children come along.
        </div>
      )}

      {/* Counts */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5 mb-10">
        <Stat label="In the store" value={t.inStore} note={`of ${p.storeTotal.toLocaleString()} in stock`} />
        <Stat label="Home: R&R" value={t.homeRnr} note="R&R's own feed and canonical pages" />
        <Stat label="Home: TES" value={t.homeTes} note="shown here, lives at TES" />
        <Stat label="Home: FIA" value={t.homeFia} note="flagged items from other categories" />
        <Stat label="By flag only" value={t.byFlagOnly} note="religious flag, category not in store" />
      </div>

      {/* Shelves */}
      <h2 className="font-medium text-lg mb-3">Shelves</h2>
      <p className="text-sm text-brand-ink/70 mb-3 max-w-prose">
        One row per flagged category, counting everything under it (a
        flagged subcategory gets its own row). &ldquo;Link only&rdquo; rows
        appear in the R&amp;R menu and send the shopper to that shelf on its
        home site; their items are not in the R&amp;R store.
      </p>
      <div className="bg-white border border-brand-ink/15 rounded-lg overflow-hidden mb-10">
        {p.shelves.length === 0 ? (
          <p className="px-4 py-6 text-sm text-brand-ink/50 text-center">No flagged categories.</p>
        ) : (
          <ul className="divide-y divide-brand-ink/5">
            {p.shelves.map((s) => (
              <li key={s.categoryId} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                <span className="truncate">
                  {s.name}
                  <span
                    className="ml-2 text-xs uppercase tracking-wider text-brand-earth"
                    title={
                      s.linkOnly
                        ? "Listed on R&R as a link to this shelf on its home site; the items are not in R&R"
                        : "The site these items live on: canonical page, merchant feed, invoice pitch, coupon"
                    }
                  >
                    {s.linkOnly ? `link only → ${siteShort(s.home)}` : `home ${siteShort(s.home)}`}
                  </span>
                  {s.count === 0 && <span className="ml-2 text-xs text-brand-ink/40">nothing in stock</span>}
                </span>
                <span className="tabular-nums">{s.count.toLocaleString()}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Religious flag */}
      <h2 className="font-medium text-lg mb-3">Religious flag</h2>
      <p className="text-sm text-brand-ink/70 mb-4 max-w-prose">
        For things that belong in the store but sit in a category that does
        not: the Noah&rsquo;s Ark cookie jar. Suggestions come from the
        title only, so expect some misses both ways. &ldquo;Yes&rdquo; adds
        the item to the store; &ldquo;No&rdquo; stops it being suggested.
        {p.declined > 0 && ` ${p.declined.toLocaleString()} declined so far.`}
        {p.unregistered > 0 &&
          ` ${p.unregistered.toLocaleString()} in-stock listings have no registry record yet and cannot be flagged until the hourly registry sync picks them up.`}
      </p>
      <ReligiousReview flagged={p.flagged} candidates={p.candidates} candidatesTotal={p.candidatesTotal} />

      {/* New eBay store categories */}
      <h2 className="font-medium text-lg mt-12 mb-3">Fill the new eBay store categories</h2>
      <p className="text-sm text-brand-ink/70 mb-4 max-w-prose">
        In-stock listings whose titles suggest Hymnals, Bibles or Church
        Cookbooks and are not in that category yet. Untick anything that
        does not belong, then move the rest. Each move changes the store
        category on the live eBay listing: the new category becomes the
        first, and the listing keeps its most specific other shelf as the
        second.
      </p>
      <div className="space-y-6">
        {p.sections.map((s) => (
          <SectionMover key={s.key} section={s} />
        ))}
      </div>

      {/* Item details from eBay */}
      <h2 className="font-medium text-lg mt-12 mb-3">Record, disc and book details</h2>
      <p className="text-sm text-brand-ink/70 mb-4 max-w-prose">
        The store&rsquo;s product pages can show artist, label, catalog
        number, speed, author, publisher and the like, taken from each eBay
        listing&rsquo;s item specifics. They are fetched one listing at a
        time, and each one is a call against eBay&rsquo;s daily limit, so
        this runs in small batches and can be stopped. New listings show up
        here as not yet looked up.
      </p>
      <SpecificsFetcher />

      <div className="mt-10">
        <Link href="/admin" className="text-sm text-brand-ink/60 hover:text-brand-ink">
          ← Back to dashboard
        </Link>
      </div>
    </section>
  );
}

function Stat({ label, value, note }: { label: string; value: number; note: string }) {
  return (
    <div className="bg-white border border-brand-ink/15 rounded-lg p-5">
      <p className="text-xs uppercase tracking-wider text-brand-ink/50 mb-2">{label}</p>
      <p className="font-marker text-3xl">{value.toLocaleString()}</p>
      <p className="text-xs text-brand-ink/50 mt-1">{note}</p>
    </div>
  );
}
