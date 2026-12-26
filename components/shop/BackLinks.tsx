"use client";
// Top of a product page: back to the shelf the shopper came from, and to all
// categories. Without a remembered shelf it offers the item's own.

import Link from "next/link";
import { useEffect, useState } from "react";
import { shelfFor, type Shelf } from "@/lib/shop/sold-core";
import type { ShelfLink } from "@/lib/shop/item-shelf";
import { RETURN_KEY, SHELF_KEY } from "./ShelfMemory";

export default function BackLinks({ itemId, shelf, allHref, allLabel, className }: {
  itemId: string; shelf: ShelfLink | null; allHref: string; allLabel: string; className: string;
}) {
  const [from, setFrom] = useState<Shelf | null>(null);
  useEffect(() => {
    try {
      setFrom(shelfFor(localStorage.getItem(SHELF_KEY), itemId));
    } catch {}
  }, [itemId]);

  return (
    <nav aria-label="Back to shopping" className="flex flex-wrap gap-x-6 gap-y-2">
      {from ? (
        <Link href={from.path} className={className} onClick={() => {
          try {
            sessionStorage.setItem(RETURN_KEY, JSON.stringify({ path: from.path, y: from.y }));
          } catch {}
        }}>
          ← Back to {from.name}
        </Link>
      ) : shelf ? (
        <Link href={shelf.href} className={className}>← More in {shelf.name}</Link>
      ) : null}
      <Link href={allHref} className={className}>{from || shelf ? allLabel : `← ${allLabel}`}</Link>
    </nav>
  );
}
