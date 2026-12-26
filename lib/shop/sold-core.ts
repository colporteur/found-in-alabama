// Pure bits of the sold section (tested in sold-core.test.mts).

/** "Sold Dec 12, 2026", in Alabama's time. The database keeps UTC. */
export function soldLabel(at: Date | string): string {
  const d = typeof at === "string" ? new Date(/[zZ]|[+-]\d\d(:?\d\d)?$/.test(at) ? at : `${at.replace(" ", "T")}Z`) : at;
  if (Number.isNaN(d.getTime())) return "Sold";
  return `Sold ${d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/Chicago" })}`;
}

/** The shelf a shopper opened an item from, kept in their own browser. */
export type Shelf = { id: string; path: string; name: string; y: number };

/** The item number in a product link ("/item/123", "/rnr/item/123?x=1"). */
export function itemIdFromPath(path: string): string | null {
  return path.match(/\/item\/(\d{6,20})(?:[/?#]|$)/)?.[1] ?? null;
}

/** The saved shelf, if it is for this item and points inside this site. */
export function shelfFor(raw: string | null, itemId: string): Shelf | null {
  try {
    const s = JSON.parse(raw ?? "") as Partial<Shelf> | null;
    if (!s || s.id !== itemId || typeof s.path !== "string" || typeof s.name !== "string" || !s.name) return null;
    if (!/^\/(?![/\\])/.test(s.path)) return null;
    return { id: itemId, path: s.path, name: s.name.slice(0, 80), y: Number(s.y) || 0 };
  } catch {
    return null;
  }
}
