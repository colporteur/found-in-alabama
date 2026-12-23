// Which journal haul each line of a package came from: the slug Todd put in
// Nifty's Private Notes (or FIA wrote there), else the haul it was tied to
// in the books.

import { db } from "@/db";
import { sql } from "drizzle-orm";

/** Per package, one entry per line; null = not known. */
export async function haulSlugsForOrders(orderIds: string[]): Promise<Map<string, Array<string | null>>> {
  const out = new Map<string, Array<string | null>>();
  if (!orderIds.length) return out;
  const res = (await db.execute(sql`
    SELECT l.order_id, COALESCE(r.haul_post_slug, a.post_slug) AS slug
    FROM ship_order_lines l
    LEFT JOIN registry_items r ON r.id = l.registry_item_id
    LEFT JOIN acquisitions a ON a.id = r.acquisition_id
    WHERE l.order_id IN (${sql.join(orderIds.map((id) => sql`${id}::uuid`), sql`, `)})`)) as unknown as { rows?: Record<string, unknown>[] };
  for (const r of res.rows ?? []) {
    const k = String(r.order_id);
    out.set(k, [...(out.get(k) ?? []), r.slug == null ? null : String(r.slug)]);
  }
  return out;
}
