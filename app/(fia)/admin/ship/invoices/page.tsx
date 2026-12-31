// /admin/ship/invoices?ids=… — 4 × 6 invoices for the chosen packages, for
// the Zebra label printer (the Nifty Pick List's "Invoices up to here", now
// from FIA's own data). Marketplace invoices carry both brands; website
// orders carry only the shop they came from. Prices are click-to-edit.
// Shipping, sales tax and Mercari's buyer protection fee print when the venue
// told FIA (eBay orders, Mercari sale emails, website orders).
// "Pick list order" puts the labels in the same order as the pick list.
// Each package gets a one-use code (20% by default; Ship → Invoice coupons) off a next order on
// either website, printed big at the bottom when there's room. COUPON-2: the
// code's prefix (FIA/TES) and a stock line + QR code follow the site the
// buyer is most likely to come back to (lib/shop/invoice-pitch.ts).
// COUPON-3: a package going to an Alabama address prints a big "Alabama
// neighbor" mark (the cue for a Found in Alabama sticker) and its code
// defaults to FIA… / foundinalabama.com (lib/shop/alabama.ts).
// A package that is mostly ephemera, or mostly Alabama-category items, also
// gets a "We buy …" line when there's room (lib/shop/invoice-webuy.ts).

import { loadShipOrders } from "@/lib/fulfillment/queue";
import { addressLabels } from "@/lib/labels/address";
import { isAlabamaAddress, isGeorgiaAddress } from "@/lib/shop/alabama";
import { pickOrder } from "@/lib/fulfillment/sku";
import { codesForOrders, couponSettings } from "@/lib/shop/coupons";
import { choosePitch, SITE_DOMAIN, type PitchSite } from "@/lib/shop/invoice-pitch";
import { planInvoicePitches } from "@/lib/shop/invoice-plan";
import QRCode from "qrcode";
import { searchPitchText, searchPitchUrl } from "@/lib/shop/invoice-search";
import { alabamaCategorySet, pickWeBuy, WE_BUY } from "@/lib/shop/invoice-webuy";
import { getBuySettings, buyingReady } from "@/lib/buying/offers";
import { EBAY_STORE_URL, page2Picks, typicalPrice, venuePitch, type Page2Item } from "@/lib/shop/invoice-page2";
import { matchByRules, type ShelfMatch } from "@/lib/shop/shelf-match";
import { JOURNAL_URL, packageHaul, PICK_LIMIT } from "@/lib/shop/invoice-options";
import { haulSlugsForOrders } from "@/lib/shop/invoice-story";
import { getAllPosts } from "@/lib/posts";
import { loadRefundHints } from "@/lib/fulfillment/refunds";
import { refundHref } from "@/lib/fulfillment/refunds-core";
import { InvoiceSheets, type InvoiceData } from "./InvoiceSheets";

export const dynamic = "force-dynamic";

const VENUE: Record<string, string> = {
  ebay: "eBay",
  mercari: "Mercari",
  poshmark: "Poshmark",
  depop: "Depop",
  whatnot: "Whatnot",
  hip: "HipPostcard",
  tes: "The Ephemeral State",
  fia: "Found in Alabama",
  rnr: "Revelry & Reverence",
};

export default async function InvoicesPage({ searchParams }: { searchParams: { ids?: string } }) {
  const ids = (searchParams.ids ?? "").split(",").filter(Boolean);
  const orders = await loadShipOrders(ids);
  // Where each package lands on the pick list for this same selection: the
  // position of its first item when the shelves are walked. Multi-item
  // orders go where their first-picked item is.
  const walk = pickOrder(
    orders.flatMap((o) => o.lines.map((l) => ({ orderId: o.id, sku: l.binSku }))),
    (x) => x.sku
  );
  const pickRank = new Map<string, number>();
  walk.forEach((x, i) => { if (!pickRank.has(x.orderId)) pickRank.set(x.orderId, i); });
  // The buyer's mailing address, printed small, when FIA has one — and
  // whether it's in Alabama (COUPON-3).
  const shipTo = new Map<string, string>();
  const alabama = new Set<string>();
  // Georgia too: the Revelry & Reverence "We buy" line goes to both states.
  const georgia = new Set<string>();
  for (const a of await addressLabels([], orders.map((o) => o.id)).catch(() => [])) {
    if (a.lines.length < 2) continue;
    shipTo.set(a.key.slice(2), a.lines.join(", "));
    if (isAlabamaAddress(a.lines)) alabama.add(a.key.slice(2));
    else if (isGeorgiaAddress(a.lines)) georgia.add(a.key.slice(2));
  }
  // COUPON-1: each package's code for a next order on either site (made the
  // first time its invoice is shown; reprints show the same one).
  const settings = await couponSettings().catch(() => null);
  // Automatic, unless Todd picked a shelf or search for the package on the
  // Ship page (shared with the DYMO coupon labels: lib/shop/invoice-plan.ts).
  const { ctx, lineCats, picked, searchCounts } = await planInvoicePitches(orders, alabama);
  // The "We buy …" line: by what's in the package, then the coupon's pitch,
  // then an Alabama address; only while that site's buying switch is on.
  const [alabamaCats, buying] = await Promise.all([
    ctx ? alabamaCategorySet().catch(() => new Set<string>()) : new Set<string>(),
    buyingReady().then((ok) => (ok ? getBuySettings() : null)).catch(() => null),
  ]);
  // Every line Todd can switch an invoice to: stores whose buying is on.
  const weBuyLines = (["fia", "tes", "rnr"] as const).filter((k) => buying?.[k].on).map((k) => WE_BUY[k]);
  const weBuyFor = (id: string) => {
    const pitch = picked.get(id);
    const site =
      ctx && buying
        ? pickWeBuy(lineCats.get(id) ?? [], ctx.tesSet, alabamaCats, pitch && { site: pitch.site, cat: pitch.cat, alabamaAddress: alabama.has(id), nearAddress: alabama.has(id) || georgia.has(id) })
        : null;
    return site && buying?.[site].on ? WE_BUY[site] : null;
  };
  const codes = await codesForOrders(orders.map((o) => ({ id: o.id, venue: o.venue, site: picked.get(o.id)!.site }))).catch((err) => {
    console.error("[invoices] coupon codes failed", err);
    return new Map();
  });
  // The stock line and QR code for each package that has a code.
  const pitches = new Map<string, { text: string | null; qr: string | null; site: PitchSite }>();
  // Marketplace packages can also carry a second label
  // (lib/shop/invoice-page2.ts): follow us there, a few items from the same
  // shelf, the We buy line. It is built for every such package here and
  // printed only when the "2nd page" box is ticked on the invoice screen.
  const page2 = new Map<string, NonNullable<InvoiceData["page2"]>>();
  // The pieces it names (lib/shop/shelf-match.ts). If that fails, the shelf
  // page one recommends, nearest in price, as before Dec 31, 2026.
  const matches = await matchByRules(orders.filter((o) => venuePitch(o.venue, EBAY_STORE_URL)).map((o) => o.id)).catch((err) => {
    console.error("[invoices] shelf matching failed; using the shelf by price", err);
    return new Map<string, ShelfMatch>();
  });
  for (const o of orders) {
    const c = codes.get(o.id);
    const second = venuePitch(o.venue, EBAY_STORE_URL);
    if (!c && !second) continue;
    const { site, cat, exact } = picked.get(o.id)!;
    const sCount = o.pitchSearch ? searchCounts.get(o.id) ?? 0 : 0;
    const searchPitch = o.pitchSearch && sCount > 0
      ? { text: searchPitchText(o.pitchSearch, sCount), url: searchPitchUrl(o.pitchSearch, c?.code) }
      : null;
    const shelfPitch = !searchPitch && ctx
      ? choosePitch({ site, startCat: cat, cats: ctx.cats, counter: ctx.counters[site], tesSet: ctx.tesSet, rnrSet: ctx.rnr?.set, min: settings?.stockMin ?? 25, slugOf: ctx.slugOf, code: c?.code, exact })
      : null;
    const p = searchPitch ?? shelfPitch;
    const url = p?.url ?? `https://${SITE_DOMAIN[site]}/${c ? `?code=${c.code}` : ""}`;
    if (c) {
      const qr =
        settings?.qr !== false
          ? await QRCode.toString(url, { type: "svg", margin: 0, errorCorrectionLevel: "M" }).catch(() => null)
          : null;
      pitches.set(o.id, { text: settings?.stockLine !== false && p ? p.text : null, qr, site });
    }
    if (second) {
      // The first four print; the rest are what "Choose items" offers.
      const target = typicalPrice(o.lines.map((l) => l.price));
      const match = matches.get(o.id);
      const items: Page2Item[] = match && match.items.length >= PICK_LIMIT
        ? match.items
        : ctx
        ? await page2Picks({ venue: o.venue, categoryId: shelfPitch?.categoryId ?? null, cats: ctx.cats, boughtTitles: o.lines.map((l) => l.title ?? ""), target, limit: 24 }).catch(() => [])
        : [];
      page2.set(o.id, {
        site,
        venue: o.venue,
        target,
        pitch: { name: second.name, head: second.head, how: second.url ? second.how : second.howNoQr, why: second.why, place: second.place },
        domain: SITE_DOMAIN[site],
        stock: p?.text ?? null,
        items,
        match: match ? { by: match.by, about: match.about, sure: match.sure && match.items.length >= PICK_LIMIT } : null,
        // The QR code here leads to our page on that marketplace (to follow
        // us); page one's coupon box has the one to Todd's own site.
        qrSvg: second.url
          ? await QRCode.toString(second.url, { type: "svg", margin: 0, errorCorrectionLevel: "M" }).catch(() => null)
          : null,
      });
    }
  }
  // The haul story line: the journal post the package's items came from, when
  // FIA knows it and it is published; the screen falls back to the general
  // journal page, and Todd can send any invoice there or turn it off.
  const qrFor = (url: string) => QRCode.toString(url, { type: "svg", margin: 0, errorCorrectionLevel: "L" }).catch(() => null);
  const posts = new Map(getAllPosts().filter((p) => p.type === "haul" && p.date).map((p) => [p.slug, p.title]));
  const lineHauls = await haulSlugsForOrders(orders.map((o) => o.id)).catch((err) => {
    console.error("[invoices] haul lookup failed", err);
    return new Map<string, Array<string | null>>();
  });
  const published = new Set(posts.keys());
  const haulQr = new Map<string, string | null>();
  const haulOf = new Map<string, string>();
  for (const o of orders) {
    const slug = packageHaul(lineHauls.get(o.id) ?? [], published);
    if (!slug) continue;
    haulOf.set(o.id, slug);
    if (!haulQr.has(slug)) haulQr.set(slug, await qrFor(`${JOURNAL_URL}/${slug}`));
  }
  const journalQr = await qrFor(JOURNAL_URL);
  // Buyers with several orders going in one package: a link to work out what
  // to give back on shipping.
  const refundHint = await loadRefundHints(orders.map((o) => o.id)).catch((err) => (console.error("[invoices] refund hints failed", err), {} as Awaited<ReturnType<typeof loadRefundHints>>));
  const data: InvoiceData[] = orders.map((o) => {
    const website = o.venue === "tes" || o.venue === "fia" || o.venue === "rnr";
    return {
      id: o.id,
      pickRank: pickRank.get(o.id) ?? Number.MAX_SAFE_INTEGER,
      brand: o.venue === "tes" ? "tes" : o.venue === "fia" ? "fia" : o.venue === "rnr" ? "rnr" : "both",
      venue: VENUE[o.venue] ?? o.venue,
      buyer: o.buyerUsername && !website ? `@${o.buyerUsername}` : o.buyerName,
      orderId: o.venueOrderId,
      shipTo: shipTo.get(o.id) ?? null,
      alabama: alabama.has(o.id),
      date: o.soldAt
        ? new Date(o.soldAt.endsWith("Z") || o.soldAt.includes("+") ? o.soldAt : `${o.soldAt}Z`).toLocaleDateString("en-US", {
            timeZone: "America/Chicago",
            dateStyle: "medium",
          })
        : "",
      shipping: o.shippingPaid,
      salesTax: o.salesTax,
      taxNote: website ? null : `collected by ${VENUE[o.venue] ?? o.venue}`,
      buyerFee: o.buyerFee,
      discount: o.discount,
      coupon: (() => {
        const c = codes.get(o.id);
        return c
          ? {
              code: c.code,
              percent: c.percent,
              expires: new Date(c.expiresAt).toLocaleDateString("en-US", { timeZone: "America/Chicago", dateStyle: "medium" }),
              site: pitches.get(o.id)?.site ?? "fia",
              stock: pitches.get(o.id)?.text ?? null,
              qrSvg: pitches.get(o.id)?.qr ?? null,
            }
          : null;
      })(),
      weBuy: weBuyFor(o.id),
      near: alabama.has(o.id) || georgia.has(o.id),
      refund: (() => {
        const h = refundHint[o.id];
        return h ? { href: refundHref(h.ids), orders: h.orders, paid: h.paid, refunded: h.saved?.refund ?? null } : null;
      })(),
      page2: page2.get(o.id) ?? null,
      haul: (() => {
        const slug = haulOf.get(o.id);
        return slug ? { slug, title: posts.get(slug) ?? slug, qrSvg: haulQr.get(slug) ?? null } : null;
      })(),
      lines: o.lines.map((l) => ({ id: l.id, title: l.title ?? "(no title)", qty: l.quantity, price: l.price, img: l.imageUrl, sku: l.binSku })),
    };
  });
  return <InvoiceSheets invoices={data} journalQr={journalQr} weBuyLines={weBuyLines} />;
}
