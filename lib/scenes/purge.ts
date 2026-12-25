// Refresh the product pages after a scene photo changes. Item pages sit in
// route groups, and Next files their cache under the full folder path, group
// included, so these say exactly that. With this, "off" is immediate whether
// or not item pages are cached.
import { revalidatePath } from "next/cache";

const ITEM_PAGES = ["/(tes)/tes/item/[itemId]", "/(fia)/item/[itemId]", "/(rnr)/rnr/item/[itemId]"];

export function refreshItemPages(): void {
  for (const p of ITEM_PAGES) {
    try {
      revalidatePath(p, "page");
    } catch (err) {
      console.warn(`[scenes] couldn't refresh ${p}:`, err);
    }
  }
}
