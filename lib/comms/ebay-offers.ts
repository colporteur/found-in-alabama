// eBay Best Offers (Phase COMMS-5): every ten minutes, look at the offers
// waiting on Todd, judge each against his rule (offer-rule.ts) and, in live
// mode, accept the ones it allows. Everything else lands in the inbox as an
// offer case with the rule's reasoning, for him to answer.
//
// Accepting commits Todd to the sale. So:
//   * an offer is judged once and recorded in comms_offers before anything
//     is sent to eBay; a row already there is never answered again by the
//     rule;
//   * the accept is claimed in the database first (open → accepting), so
//     two overlapping runs can't both send it;
//   * anything unclear — more than one item in the offer, a currency other
//     than USD, a price that can't be read, an ended listing — is left;
//   * at most MAX_ACCEPTS per run.
// Buyer messages on offers are untrusted text: stored and shown, nothing
// more.

import { and, eq, inArray, notInArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { appSettings, commsCases, commsMessages, commsOffers } from "@/db/schema";
import { tradingCall } from "@/lib/ebay/client";
import { getOnSaleLookup } from "@/lib/ebay/active-sales";
import { decodeEntities } from "@/lib/ebay/entities";
import { awaitingSeller, checkCounter, COUNTER_NOTE_MAX, parseBestOffers, parseItemPrices, respondSucceeded, type EbayItemPrices, type EbayOffer } from "./ebay-offers-core";
import { cleanOfferSettings, decideOffer, usd, type OfferDecision, type OfferSettings } from "./offer-rule";
import { previewOf } from "./ebay-core";

const SETTINGS_KEY = "commsOffers";
const MAX_ACCEPTS = 15;
const MAX_NEW = 40;

export async function getOfferSettings(): Promise<OfferSettings> {
  const [row] = await db.select().from(appSettings).where(eq(appSettings.key, SETTINGS_KEY)).limit(1);
  return cleanOfferSettings(row?.value);
}

export async function saveOfferSettings(raw: unknown): Promise<OfferSettings> {
  const value = cleanOfferSettings(raw);
  await db.insert(appSettings).values({ key: SETTINGS_KEY, value, updatedAt: new Date() }).onConflictDoUpdate({ target: appSettings.key, set: { value, updatedAt: new Date() } });
  return value;
}

async function fetchActiveOffers(): Promise<EbayOffer[]> {
  const out: EbayOffer[] = [];
  for (let page = 1; page <= 5; page++) {
    const res = await tradingCall("GetBestOffers", { BestOfferStatus: "Active", DetailLevel: "ReturnAll", Pagination: { EntriesPerPage: 100, PageNumber: page } });
    const batch = parseBestOffers(res);
    out.push(...batch);
    const pages = Number((((res as Record<string, unknown>).PaginationResult ?? {}) as Record<string, unknown>).TotalNumberOfPages ?? 1);
    if (!batch.length || !Number.isFinite(pages) || page >= pages) break;
  }
  return out;
}

async function fetchPrices(itemId: string): Promise<EbayItemPrices | null> {
  const res = await tradingCall("GetItem", { ItemID: itemId, DetailLevel: "ReturnAll", IncludeItemSpecifics: false });
  return parseItemPrices(res);
}

type Judged = { decision: OfferDecision; asking: number | null; original: number | null; listedAt: Date | null };

/** The rule's view of one offer. Never throws: a problem is a "leave" with the reason. */
async function judge(o: EbayOffer, settings: OfferSettings, prices: EbayItemPrices | null, sales: Awaited<ReturnType<typeof getOnSaleLookup>>): Promise<Judged> {
  const leave = (reason: string, p = prices): Judged => ({ decision: { verdict: "leave", floor: null, aged: false, onSale: false, reason }, asking: p?.asking ?? null, original: p?.original ?? null, listedAt: p?.listedAt ?? null });
  if (!prices) return leave("eBay didn't return the listing, so the rule didn't decide.");
  if (prices.status && prices.status !== "Active") return leave(`The listing is ${prices.status.toLowerCase()} on eBay.`);
  if ((o.currency && o.currency !== "USD") || (prices.currency && prices.currency !== "USD")) return leave("The offer isn't in US dollars.");
  if (o.quantity > 1) return leave(`The offer is for ${o.quantity} of this item; offers for more than one are left for you.`);
  let original = prices.original;
  if (original == null && prices.asking != null) {
    // A sale started from this tool that eBay didn't mark on the item.
    const badge = sales.byListingId.get(o.itemId) ?? prices.storeCategoryIds.map((c) => sales.byCategoryId.get(c)).find(Boolean);
    if (badge && badge.discountPercent > 0 && badge.discountPercent < 90) original = Math.round((prices.asking / (1 - badge.discountPercent / 100)) * 100) / 100;
  }
  const decision = decideOffer({ amount: o.price, asking: prices.asking, original, listedAt: prices.listedAt }, settings);
  return { decision, asking: prices.asking, original: original ?? prices.asking, listedAt: prices.listedAt };
}

async function upsertCase(o: EbayOffer, j: Judged, state: "needs_reply" | "resolved", note: string | null): Promise<string | null> {
  const key = `offer|${o.offerId}`;
  const now = new Date();
  const title = o.title ? decodeEntities(o.title) : null;
  const line = `Offer of ${usd(o.price)}${j.asking != null ? ` on a ${usd(j.asking)} listing` : ""}${j.original != null && j.asking != null && j.original > j.asking + 0.005 ? ` (was ${usd(j.original)})` : ""}.`;
  const [made] = await db
    .insert(commsCases)
    .values({ venue: "ebay", kind: "offer", state, venueThreadId: key, buyerUsername: o.buyer, title, refType: "listing", refId: o.itemId, dueAt: o.expiresAt, lastInboundAt: now, lastMessageAt: now, preview: previewOf(`${line} ${j.decision.reason}`), openUrl: `https://www.ebay.com/itm/${o.itemId}`, ...(state === "resolved" ? { resolvedAt: now, updatedBy: "offer rule" } : {}) })
    .onConflictDoNothing()
    .returning({ id: commsCases.id });
  const id = made?.id ?? (await db.select({ id: commsCases.id }).from(commsCases).where(and(eq(commsCases.venue, "ebay"), eq(commsCases.venueThreadId, key))).limit(1))[0]?.id ?? null;
  if (!id || !made) return id;
  const rows: (typeof commsMessages.$inferInsert)[] = [{ caseId: id, source: "ebay_api", direction: "in", venueMessageId: `${key}:offer`, sender: o.buyer, body: [line, o.message ? `Buyer's note: ${decodeEntities(o.message)}` : null, j.decision.reason].filter(Boolean).join("\n"), sentAt: now }];
  if (note) rows.push({ caseId: id, source: "portal", direction: "out", venueMessageId: `${key}:answer`, sender: "offer rule", body: note, sentAt: new Date(now.getTime() + 1000) });
  await db.insert(commsMessages).values(rows).onConflictDoNothing();
  return id;
}

async function closeCase(caseId: string | null, who: string, note: string, key: string): Promise<void> {
  if (!caseId) return;
  const now = new Date();
  await db.insert(commsMessages).values({ caseId, source: "portal", direction: "out", venueMessageId: `${key}:answer`, sender: who, body: note, sentAt: now }).onConflictDoNothing();
  await db.update(commsCases).set({ state: "resolved", resolvedAt: now, lastOutboundAt: now, lastMessageAt: now, updatedBy: who, updatedAt: now }).where(eq(commsCases.id, caseId));
}

type Counter = { price: number; note: string | null };

/** Send one accept, decline or counter to eBay. The row must already be claimed. */
async function respond(itemId: string, offerId: string, action: "Accept" | "Decline" | "Counter", counter?: Counter): Promise<{ ok: boolean; detail: string | null }> {
  try {
    const res = await tradingCall("RespondToBestOffer", {
      ItemID: itemId,
      BestOfferID: offerId,
      Action: action,
      ...(counter ? { CounterOfferPrice: { "@_currencyID": "USD", "#text": counter.price.toFixed(2) }, CounterOfferQuantity: 1, ...(counter.note ? { SellerResponse: counter.note } : {}) } : {}),
    });
    return respondSucceeded(res);
  } catch (err) {
    return { ok: false, detail: err instanceof Error ? err.message.slice(0, 300) : "eBay call failed" };
  }
}

export type OfferSyncResult = { mode: string; active: number; fresh: number; accepted: number; left: number; wouldAccept: number; failed: number; ended: number; errors: string[] };

export async function syncEbayOffers(): Promise<OfferSyncResult> {
  const settings = await getOfferSettings();
  const out: OfferSyncResult = { mode: settings.mode, active: 0, fresh: 0, accepted: 0, left: 0, wouldAccept: 0, failed: 0, ended: 0, errors: [] };
  if (settings.mode === "off") return out;
  // Deployed before migration 0062 has run: do nothing at all (no record, no accept).
  try {
    await db.execute(sql`SELECT 1 FROM comms_offers LIMIT 1`);
  } catch {
    out.mode = "not_ready";
    return out;
  }

  const now = new Date();
  const all = await fetchActiveOffers();
  const waiting = all.filter((o) => awaitingSeller(o, now));
  out.active = waiting.length;

  const ids = waiting.map((o) => o.offerId);
  const known = ids.length ? await db.select({ id: commsOffers.venueOfferId, rowId: commsOffers.id, status: commsOffers.status, amount: commsOffers.amount, caseId: commsOffers.caseId }).from(commsOffers).where(and(eq(commsOffers.venue, "ebay"), inArray(commsOffers.venueOfferId, ids))) : [];
  const have = new Set(known.map((k) => k.id));
  // A buyer's answer to Todd's counter normally arrives as an offer of its own.
  // Should eBay reuse the first offer's id instead, a new price on it means the
  // buyer came back: hand it to Todd rather than skip it as already answered.
  for (const k of known) {
    const o = waiting.find((w) => w.offerId === k.id);
    if (!o || k.status !== "countered" || Math.abs(o.price - Number(k.amount)) < 0.005) continue;
    const line = `The buyer came back with ${usd(o.price)}.`;
    await db.update(commsOffers).set({ status: "open", amount: o.price.toFixed(2), expiresAt: o.expiresAt, reason: line, updatedAt: now }).where(and(eq(commsOffers.id, k.rowId), eq(commsOffers.status, "countered")));
    if (!k.caseId) continue;
    await db.insert(commsMessages).values({ caseId: k.caseId, source: "ebay_api", direction: "in", venueMessageId: `offer|${o.offerId}:back:${o.price.toFixed(2)}`, sender: o.buyer, body: [line, o.message ? `Buyer's note: ${decodeEntities(o.message)}` : null].filter(Boolean).join("\n"), sentAt: now }).onConflictDoNothing();
    await db.update(commsCases).set({ state: "needs_reply", resolvedAt: null, dueAt: o.expiresAt, lastInboundAt: now, lastMessageAt: now, preview: previewOf(line), updatedAt: now }).where(eq(commsCases.id, k.caseId));
  }
  // Highest first, so of two acceptable offers on one item the better wins.
  const fresh = waiting.filter((o) => !have.has(o.offerId)).sort((a, b) => b.price - a.price).slice(0, MAX_NEW);
  out.fresh = fresh.length;

  // An accept that was claimed but never finished (the run was cut off):
  // not known to have gone out, never retried by the rule. Over to Todd.
  const stuck = await db
    .update(commsOffers)
    .set({ status: "failed", error: "An answer to this offer was interrupted before eBay confirmed it. Check it on eBay before answering again.", updatedAt: now })
    .where(and(eq(commsOffers.venue, "ebay"), eq(commsOffers.status, "accepting"), sql`${commsOffers.updatedAt} < now() - interval '5 minutes'`))
    .returning();
  for (const row of stuck) {
    const o = waiting.find((w) => w.offerId === row.venueOfferId);
    if (!o) continue; // no longer active: the sweep below closes it
    out.failed++;
    const caseId = await upsertCase(o, { decision: { verdict: "leave", floor: row.floor == null ? null : Number(row.floor), aged: false, onSale: false, reason: "An answer was started and cut off. Check this offer on eBay before answering." }, asking: row.asking == null ? null : Number(row.asking), original: row.original == null ? null : Number(row.original), listedAt: row.listedAt }, "needs_reply", null);
    await db.update(commsOffers).set({ caseId }).where(eq(commsOffers.id, row.id));
  }

  const sales = fresh.length ? await getOnSaleLookup(now) : { byListingId: new Map(), byCategoryId: new Map() };
  const priceCache = new Map<string, EbayItemPrices | null>();
  const soldTo = new Set<string>();

  for (const o of fresh) {
    try {
      if (!priceCache.has(o.itemId)) priceCache.set(o.itemId, await fetchPrices(o.itemId).catch(() => null));
      const j = await judge(o, settings, priceCache.get(o.itemId) ?? null, sales);
      const base = { venue: "ebay", venueOfferId: o.offerId, itemRef: o.itemId, title: o.title ? decodeEntities(o.title) : null, buyer: o.buyer, amount: o.price.toFixed(2), quantity: o.quantity, asking: j.asking?.toFixed(2) ?? null, original: j.original?.toFixed(2) ?? null, listedAt: j.listedAt, floor: j.decision.floor?.toFixed(2) ?? null, verdict: j.decision.verdict, reason: j.decision.reason, expiresAt: o.expiresAt };
      const go = j.decision.verdict === "accept" && settings.mode === "live" && out.accepted < MAX_ACCEPTS && !soldTo.has(o.itemId);
      // Recorded (and, to accept, claimed) before eBay hears anything.
      const [row] = await db.insert(commsOffers).values({ ...base, status: go ? "accepting" : "open" }).onConflictDoNothing().returning({ id: commsOffers.id });
      if (!row) continue; // another run got here first

      if (!go) {
        const watch = j.decision.verdict === "accept";
        if (watch) out.wouldAccept++;
        else out.left++;
        const why = watch ? (settings.mode === "watch" ? " Watch mode is on, so it was left for you." : soldTo.has(o.itemId) ? " A higher offer on this item was accepted in the same pass." : " Left for you: the per-run limit on automatic accepts was reached.") : "";
        const caseId = await upsertCase(o, { ...j, decision: { ...j.decision, reason: j.decision.reason + why } }, "needs_reply", null);
        await db.update(commsOffers).set({ caseId, reason: j.decision.reason + why }).where(eq(commsOffers.id, row.id));
        continue;
      }

      const r = await respond(o.itemId, o.offerId, "Accept");
      if (r.ok) {
        out.accepted++;
        soldTo.add(o.itemId);
        const caseId = await upsertCase(o, j, "resolved", `Accepted automatically. ${j.decision.reason}`);
        await db.update(commsOffers).set({ status: "accepted", actedBy: "offer rule", actedAt: new Date(), caseId, updatedAt: new Date() }).where(eq(commsOffers.id, row.id));
      } else {
        out.failed++;
        const caseId = await upsertCase(o, { ...j, decision: { ...j.decision, reason: `${j.decision.reason} The automatic accept didn't go through (${r.detail ?? "no detail"}); check it on eBay.` } }, "needs_reply", null);
        await db.update(commsOffers).set({ status: "failed", error: r.detail, caseId, updatedAt: new Date() }).where(eq(commsOffers.id, row.id));
      }
    } catch (err) {
      out.errors.push(`offer ${o.offerId}: ${err instanceof Error ? err.message.slice(0, 200) : "error"}`);
    }
  }

  // Offers Todd answered on eBay, or that lapsed: no longer waiting on him.
  const gone = await db
    .update(commsOffers)
    .set({ status: "gone", updatedAt: new Date() })
    .where(and(eq(commsOffers.venue, "ebay"), inArray(commsOffers.status, ["open", "failed"]), ids.length ? notInArray(commsOffers.venueOfferId, ids) : sql`true`))
    .returning({ caseId: commsOffers.caseId });
  out.ended = gone.length;
  const caseIds = gone.map((g) => g.caseId).filter((c): c is string => !!c);
  if (caseIds.length) await db.update(commsCases).set({ state: "resolved", resolvedAt: new Date(), updatedBy: "offer ended" }).where(and(inArray(commsCases.id, caseIds), eq(commsCases.state, "needs_reply")));

  // A counter Todd sent sits in Waiting. Buyers get about two days; after
  // three with nothing back there is nothing left to wait for.
  await db
    .update(commsCases)
    .set({ state: "resolved", resolvedAt: new Date(), updatedBy: "counter ended" })
    .where(and(eq(commsCases.state, "waiting"), inArray(commsCases.id, db.select({ id: commsOffers.caseId }).from(commsOffers).where(and(eq(commsOffers.venue, "ebay"), eq(commsOffers.status, "countered"), sql`${commsOffers.actedAt} < now() - interval '3 days'`)))));
  return out;
}

export type OfferRow = typeof commsOffers.$inferSelect;

export async function offerForCase(caseId: string): Promise<OfferRow | null> {
  try {
    const [row] = await db.select().from(commsOffers).where(eq(commsOffers.caseId, caseId)).limit(1);
    return row ?? null;
  } catch {
    return null; // table not migrated yet
  }
}

export async function recentOffers(limit = 40): Promise<OfferRow[]> {
  try {
    return await db.select().from(commsOffers).orderBy(sql`${commsOffers.createdAt} DESC`).limit(limit);
  } catch {
    return [];
  }
}

/** Todd's own answer from the case page. */
export async function answerOffer(id: string, action: "accept" | "decline", who: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const [claimed] = await db
    .update(commsOffers)
    .set({ status: "accepting", updatedAt: new Date() })
    .where(and(eq(commsOffers.id, id), eq(commsOffers.venue, "ebay"), inArray(commsOffers.status, ["open", "failed"])))
    .returning();
  if (!claimed || !claimed.itemRef) return { ok: false, error: "That offer has already been answered or has ended. Reload the page." };
  const r = await respond(claimed.itemRef, claimed.venueOfferId, action === "accept" ? "Accept" : "Decline");
  if (!r.ok) {
    await db.update(commsOffers).set({ status: "failed", error: r.detail, updatedAt: new Date() }).where(eq(commsOffers.id, id));
    return { ok: false, error: `eBay didn't take it: ${r.detail ?? "no detail"}` };
  }
  await db.update(commsOffers).set({ status: action === "accept" ? "accepted" : "declined", actedBy: who, actedAt: new Date(), error: null, updatedAt: new Date() }).where(eq(commsOffers.id, id));
  await closeCase(claimed.caseId, who, action === "accept" ? `Accepted ${usd(Number(claimed.amount))}.` : `Declined ${usd(Number(claimed.amount))}.`, `offer|${claimed.venueOfferId}`);
  return { ok: true };
}

/** Todd's counter from the case page. One item only; the case then waits on the buyer. */
export async function counterOffer(id: string, price: unknown, note: string, who: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const [offer] = await db.select().from(commsOffers).where(and(eq(commsOffers.id, id), eq(commsOffers.venue, "ebay"))).limit(1);
  if (!offer) return { ok: false, error: "No such offer." };
  const checked = checkCounter(price, { amount: Number(offer.amount), asking: offer.asking == null ? null : Number(offer.asking), quantity: offer.quantity });
  if (!checked.ok) return checked;
  const text = note.trim();
  if (text.length > COUNTER_NOTE_MAX) return { ok: false, error: `The note can be up to ${COUNTER_NOTE_MAX} characters.` };

  // Claimed at the amount Todd was looking at, so a newer offer can't be countered by mistake.
  const [claimed] = await db
    .update(commsOffers)
    .set({ status: "accepting", updatedAt: new Date() })
    .where(and(eq(commsOffers.id, id), eq(commsOffers.amount, offer.amount), inArray(commsOffers.status, ["open", "failed"])))
    .returning();
  if (!claimed || !claimed.itemRef) return { ok: false, error: "That offer has already been answered or has ended. Reload the page." };
  const r = await respond(claimed.itemRef, claimed.venueOfferId, "Counter", { price: checked.price, note: text || null });
  const now = new Date();
  if (!r.ok) {
    await db.update(commsOffers).set({ status: "failed", error: r.detail, updatedAt: now }).where(eq(commsOffers.id, id));
    return { ok: false, error: `eBay didn't take it: ${r.detail ?? "no detail"}` };
  }
  const line = `Countered ${usd(Number(claimed.amount))} with ${usd(checked.price)}.`;
  await db.update(commsOffers).set({ status: "countered", reason: line, actedBy: who, actedAt: now, error: null, updatedAt: now }).where(eq(commsOffers.id, id));
  if (claimed.caseId) {
    await db.insert(commsMessages).values({ caseId: claimed.caseId, source: "portal", direction: "out", venueMessageId: `offer|${claimed.venueOfferId}:counter:${checked.price.toFixed(2)}`, sender: who, body: text ? `${line}\nNote to buyer: ${text}` : line, sentAt: now }).onConflictDoNothing();
    await db.update(commsCases).set({ state: "waiting", dueAt: null, lastOutboundAt: now, lastMessageAt: now, preview: previewOf(line), updatedBy: who, updatedAt: now }).where(eq(commsCases.id, claimed.caseId));
  }
  return { ok: true };
}
