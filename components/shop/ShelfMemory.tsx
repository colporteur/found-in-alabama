"use client";
// Remembers which shelf an item was opened from, so its page can offer the
// way back. It lives in the shopper's browser, not the web address: product
// pages stay cacheable and search engines see one address per item.

import { useEffect } from "react";
import { itemIdFromPath } from "@/lib/shop/sold-core";

export const SHELF_KEY = "shelf";
export const RETURN_KEY = "shelf-return";

/** Put this on any page of item cards. */
export default function ShelfMemory({ name }: { name: string }) {
  useEffect(() => {
    const here = () => window.location.pathname + window.location.search;
    // Coming back: return to the same spot in the list.
    try {
      const back = JSON.parse(sessionStorage.getItem(RETURN_KEY) ?? "null") as { path?: string; y?: number } | null;
      sessionStorage.removeItem(RETURN_KEY);
      if (back?.path === here() && back.y) requestAnimationFrame(() => requestAnimationFrame(() => window.scrollTo(0, back.y!)));
    } catch {}
    const remember = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      const id = a && a.origin === window.location.origin ? itemIdFromPath(a.pathname) : null;
      if (!id) return;
      try {
        localStorage.setItem(SHELF_KEY, JSON.stringify({ id, path: here(), name, y: Math.round(window.scrollY) }));
      } catch {}
    };
    // auxclick: opened in a new tab with the middle button.
    document.addEventListener("click", remember, true);
    document.addEventListener("auxclick", remember, true);
    return () => {
      document.removeEventListener("click", remember, true);
      document.removeEventListener("auxclick", remember, true);
    };
  }, [name]);
  return null;
}
