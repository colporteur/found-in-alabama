// Offers buyers make on Whatnot and Mercari (Phase COMMS-5b): what the
// extension read from those pages becomes inbox offer cases, each with what
// Todd's rule makes of it. Read only: nothing is accepted, countered or
// declined from here; the case links to the marketplace's own page.
//
// Uses comms_offers (0062) and the inbox tables; no migration.

import { and, eq, inArray, notInArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { commsCases, commsMessages, commsOffers } from "@/db/schema";
import type { Classified } from "./classify";
import { threadKey, venueName } from "./email-core";
import { previewOf } from "./ebay-core";
import { getOfferSettings } from "./ebay-offers";
import { decideOffer, usd } from "./offer-rule";
import { OFFER_PAGE, type OfferVenue, type VenueOffer } from "./venue-offers-core";

type Facts = { title: string | null; listedAt: Date | null };
const asDate = (v: unknown): Date | null => {
  if (v == null) return null;
  const d = v instanceof Date ? v : new Date(`${String(v).replace(" ", "T")}${/[zZ]|[+-]\d\d(:?\d\d)?$/.test(String(v)) ? "" : "Z"}`);
  return Number.isNaN(d.getTime()) ? null : d;
};

/**
 * What the item registry knows about the listing: its title (Mercari's list
 * has none) and how long it has been for sale. The age is the eBay listing's
 * start when the item is on eBay too, else when the registry first saw it.
 */
async function listingFacts(venue: OfferVenue, o: VenueOffer): Promise<Facts> {
  try {
    const res = (await db.execute(
      o.itemRef
        ? sql`SELECT r.title, r.created_at, e.start_time
              FROM venue_listings v JOIN registry_items r ON r.id = v.registry_item_id
              LEFT JOIN ebay_listings e ON e.item_id = r.primary_ebay_item_id
              WHERE v.venue = ${venue} AND v.venue_listing_id = ${o.itemRef} LIMIT 1`
        : sql`SELECT r.title, r.created_at, e.start_time
              FROM registry_items r LEFT JOIN ebay_listings e ON e.item_id = r.primary_ebay_item_id
              WHERE lower(r.title) = lower(${o.title ?? ""})
              ORDER BY EXISTS (SELECT 1 FROM venue_listings v WHERE v.registry_item_id = r.id AND v.venue = ${venue}) DESC, r.created_at ASC LIMIT 1`
    )) as unknown as { rows?: { title: string | null; created_at: unknown; start_time: unknown }[] };
    const r = res.rows?.[0];
    if (!r) return { title: null, listedAt: null };
    const dates = [asDate(r.start_time), asDate(r.created_at)].filter((d): d is Date => !!d).sort((a, b) => a.getTime() - b.getTime());
    return { title: r.title, listedAt: dates[0] ?? null };
  } catch {
    return { title: null, listedAt: null }; // the registry is a help, not a need
  }
}

export type VenueOfferResult = { mode: string; seen: number; fresh: number; meets: number; ended: number; errors: string[] };

/**
 * `offers` is the complete list the venue's page showed just now. New ones
 * open a case; ones that are no longer on the page (answered in the app,
 * withdrawn or lapsed) close theirs.
 */
export async function ingestVenueOffers(venue: OfferVenue, offers: VenueOffer[]): Promise<VenueOfferResult> {
  const settings = await getOfferSettings();
  const out: VenueOfferResult = { mode: settings.mode, seen: offers.length, fresh: 0, meets: 0, ended: 0, errors: [] };
  if (settings.mode === "off") return out;
  const name = venueName(venue);
  const keys = offers.map((o) => o.key);
  const known = keys.length ? await db.select().from(commsOffers).where(and(eq(commsOffers.venue, venue), inArray(commsOffers.venueOfferId, keys))) : [];
  const byKey = new Map(known.map((k) => [k.venueOfferId, k]));
  const now = new Date();

  for (const o of offers) {
    try {
      const had = byKey.get(o.key);
      if (had) {
        // Still there. One that had dropped off the page and come back is open again.
        if (had.status === "gone") {
          await db.update(commsOffers).set({ status: "open", expiresAt: o.expiresAt ?? had.expiresAt, updatedAt: now }).where(eq(commsOffers.id, had.id));
          if (had.caseId) await db.update(commsCases).set({ state: "needs_reply", resolvedAt: null, dueAt: o.expiresAt ?? undefined, updatedBy: "offer back", updatedAt: now }).where(eq(commsCases.id, had.caseId));
        }
        continue;
      }
      const facts = await listingFacts(venue, o);
      const title = o.title ?? facts.title;
      // These pages show no sale price, so the listing's price is both asking and original.
      const d = decideOffer({ amount: o.amount, asking: o.asking, original: o.asking, listedAt: facts.listedAt }, settings, now);
      const reason = d.verdict === "accept" ? `${d.reason} It meets your rule: accept it on ${name}.` : d.reason;
      if (d.verdict === "accept") out.meets++;
      const line = `Offer of ${usd(o.amount)}${o.asking != null ? ` on a ${usd(o.asking)} listing` : ""}${o.buyer ? ` from ${o.buyer}` : ""}.`;
      // Same key the notification-email reader uses, so its email and this join one case.
      const key = title ? threadKey({ kind: "offer", venue, username: o.buyer, title } as Classified, o.key) : `offer|${o.key}`;
      const [made] = await db
        .insert(commsCases)
        .values({ venue, kind: "offer", state: "needs_reply", venueThreadId: key, buyerUsername: o.buyer, title: title ?? `${name} offer`, refType: o.itemRef ? "listing" : null, refId: o.itemRef, dueAt: o.expiresAt, lastInboundAt: now, lastMessageAt: now, openUrl: OFFER_PAGE[venue] })
        .onConflictDoNothing()
        .returning({ id: commsCases.id });
      const caseId = made?.id ?? (await db.select({ id: commsCases.id }).from(commsCases).where(and(eq(commsCases.venue, venue), eq(commsCases.venueThreadId, key))).limit(1))[0]?.id ?? null;
      if (caseId) {
        await db.insert(commsMessages).values({ caseId, source: "extension", direction: "in", venueMessageId: `${o.key}:offer`, sender: o.buyer ?? name, body: `${line}\n${reason}`, sentAt: now }).onConflictDoNothing();
        await db
          .update(commsCases)
          .set({ state: "needs_reply", resolvedAt: null, openUrl: OFFER_PAGE[venue], preview: previewOf(`${line} ${reason}`), lastInboundAt: now, lastMessageAt: now, ...(o.expiresAt ? { dueAt: o.expiresAt } : {}), ...(o.buyer ? { buyerUsername: o.buyer } : {}), updatedAt: now })
          .where(eq(commsCases.id, caseId));
      }
      await db
        .insert(commsOffers)
        .values({ venue, venueOfferId: o.key, itemRef: o.itemRef, title, buyer: o.buyer, amount: o.amount.toFixed(2), quantity: 1, asking: o.asking?.toFixed(2) ?? null, original: o.asking?.toFixed(2) ?? null, listedAt: facts.listedAt, floor: d.floor?.toFixed(2) ?? null, verdict: d.verdict, reason, status: "open", expiresAt: o.expiresAt, caseId })
        .onConflictDoNothing();
      out.fresh++;
    } catch (err) {
      out.errors.push(`${venue} offer: ${err instanceof Error ? err.message.slice(0, 160) : "error"}`);
      if (out.errors.length >= 3) break;
    }
  }

  // No longer on the page: answered in the app, withdrawn, or lapsed.
  const gone = await db
    .update(commsOffers)
    .set({ status: "gone", updatedAt: now })
    .where(and(eq(commsOffers.venue, venue), eq(commsOffers.status, "open"), keys.length ? notInArray(commsOffers.venueOfferId, keys) : sql`true`))
    .returning({ caseId: commsOffers.caseId });
  out.ended = gone.length;
  const caseIds = [...new Set(gone.map((g) => g.caseId).filter((c): c is string => !!c))];
  // A case stays open while another offer on it is still waiting.
  for (const id of caseIds) {
    const [still] = await db.select({ id: commsOffers.id }).from(commsOffers).where(and(eq(commsOffers.caseId, id), eq(commsOffers.status, "open"))).limit(1);
    if (!still) await db.update(commsCases).set({ state: "resolved", resolvedAt: now, updatedBy: "offer ended", updatedAt: now }).where(and(eq(commsCases.id, id), eq(commsCases.state, "needs_reply")));
  }
  return out;
}
