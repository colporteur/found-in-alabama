// Bulk percentage price change for listing drafts. Pure math only, so the
// admin page can preview exactly what the server will save.

/** The .87 price nearest to `v` (12.50 → 12.87, 12.20 → 11.87, 0.40 → 0.87).
 *  A tie goes up. Never below $0.87. */
export function nearest87(v: number): number {
  // The .87s on either side of v; pick the closer one (a tie goes up).
  const own = Math.floor(v) + 0.87;
  const below = own > v ? own - 1 : own;
  const above = below + 1;
  const pick = v - below < above - v ? below : above;
  return Math.max(0.87, Math.round(pick * 100) / 100);
}

/** Apply `pct` (e.g. 10 or -15) to `price`, then round. Returns null when the
 *  result isn't a usable price. */
export function adjustPrice(price: number, pct: number, round87: boolean): number | null {
  if (!(price > 0) || !Number.isFinite(pct)) return null;
  const raw = price * (1 + pct / 100);
  if (!(raw > 0)) return null;
  const out = round87 ? nearest87(raw) : Math.round(raw * 100) / 100;
  return out > 0 ? out : null;
}
