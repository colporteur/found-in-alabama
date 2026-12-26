// Revelry & Reverence search: titles in the store, every word must match.

import type { Metadata } from "next";
import { searchRnrItems } from "@/lib/rnr/storefront";
import { rnrPrefix } from "@/lib/rnr/host";
import ShelfMemory from "@/components/shop/ShelfMemory";
import RnrItemCard from "@/components/rnr/RnrItemCard";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Search",
  robots: { index: false },
};

type SP = { [key: string]: string | string[] | undefined };

export default async function RnrSearchPage({ searchParams }: { searchParams: SP }) {
  const raw = searchParams.q;
  const q = (Array.isArray(raw) ? raw[0] ?? "" : raw ?? "").slice(0, 120).trim();
  const { items, total } = q ? await searchRnrItems(q) : { items: [], total: 0 };

  return (
    <section className="container-content py-10">
      <ShelfMemory name="your search" />
      <h1 className="font-display uppercase text-3xl md:text-5xl leading-tight mb-4">Search the shelves</h1>
      <form action={`${rnrPrefix()}/search`} method="get" className="flex gap-2 max-w-xl mb-6">
        <input
          type="search"
          name="q"
          defaultValue={q}
          placeholder="hymnal, Statler Brothers, cookbook…"
          aria-label="Search the store"
          className="flex-1 border-2 border-rnr-ink rounded-md px-3 py-2 bg-white focus:outline-none focus:bg-rnr-yellow/10"
        />
        <button
          type="submit"
          className="font-display uppercase tracking-wide px-5 py-2 rounded-md border-2 border-rnr-ink bg-rnr-yellow hover:bg-rnr-yellow-dark"
        >
          Search
        </button>
      </form>

      {q && (
        <p className="text-rnr-ink/70 mb-6">
          {total === 0
            ? `Nothing in stock matches “${q}”. Try fewer words.`
            : `${total.toLocaleString()} in stock${items.length < total ? `, showing the newest ${items.length}` : ""}.`}
        </p>
      )}

      {items.length > 0 && (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
          {items.map((item) => (
            <RnrItemCard key={item.itemId} item={item} />
          ))}
        </div>
      )}
    </section>
  );
}
