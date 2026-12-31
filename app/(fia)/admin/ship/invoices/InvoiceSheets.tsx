"use client";

// 4 × 6 invoice sheets (layout carried over from the Nifty Pick List
// extension v1.4: grayscale, black on white for the Zebra thermal printer,
// one invoice per label, long orders flow onto more labels). Prices and
// totals are editable before printing; Print records the packages as
// invoiced.

import { Fragment, type CSSProperties, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { planForced, planInvoiceExtras, ROOM_STEPS, type CouponLayout } from "@/lib/shop/coupon-fit";
import { chosenWeBuy, cleanOptions, JOURNAL_SHOWN, mergePicks, PICK_LIMIT, storyLine, withOption, type InvoiceOptions, type StoryLine, type StoryMode } from "@/lib/shop/invoice-options";
import type { Page2Item } from "@/lib/shop/invoice-page2-core";
import { SITES } from "@/lib/sites";
import { OptionsBar } from "./OptionsBar";

const PICK_ORDER_KEY = "fia.invoices.pickOrder";

/** A store's "We buy …" line (WE_BUY in lib/shop/invoice-webuy.ts). */
export type WeBuyLine = { site: "fia" | "tes" | "rnr"; text: string; url: string };

export type InvoiceData = {
  id: string;
  /** Position on the pick list for this selection (lower = picked first). */
  pickRank: number;
  brand: "both" | "tes" | "fia" | "rnr";
  venue: string;
  buyer: string | null;
  orderId: string | null;
  /** Mailing address, one line, when FIA has it (eBay, website, some Depop). */
  shipTo: string | null;
  /** Ships to an Alabama address: print the mark (sticker cue). */
  alabama?: boolean;
  date: string;
  shipping: number | null;
  /** Sales tax the buyer paid; the marketplace collects and remits it. */
  salesTax: number | null;
  taxNote: string | null;
  /** Mercari's buyer protection fee. */
  buyerFee: number | null;
  /** Website orders: what an invoice code took off. */
  discount: number | null;
  /** This package's code for the next order on either site (COUPON-1). */
  coupon: {
    code: string;
    percent: number;
    expires: string;
    /** The site the buyer is pitched (COUPON-2); the code works on both. */
    site?: "fia" | "tes" | "rnr";
    /** "theephemeralstate.com has over 4,300 postcards in stock today" */
    stock?: string | null;
    /** QR code (SVG) to that shelf, with the code filled in. */
    qrSvg?: string | null;
  } | null;
  /** "We buy old paper in bulk" + the page, for a package that is mostly
   *  ephemera or mostly Alabama items; printed only when there's room. */
  weBuy?: WeBuyLine | null;
  /** Known to be going to Alabama or Georgia, where Todd buys records and libraries. */
  near?: boolean;
  /** Marketplace packages only: what the optional second label carries
   *  (lib/shop/invoice-page2.ts). Printed when "2nd page" is ticked. */
  page2?: {
    site: "fia" | "tes" | "rnr";
    /** The follow-us ask for the marketplace the buyer used (venuePitch). */
    pitch: { name: string; head: string; how: string; why: string; place: string };
    domain: string;
    /** "theephemeralstate.com has over 4,300 postcards in stock today" */
    stock: string | null;
    /** Best first; the first four print unless Todd picks others. */
    items: Page2Item[];
    /** How they were chosen (lib/shop/shelf-match.ts); null = the old way, by shelf and price. */
    match?: ShelfMatchInfo | null;
    /** The marketplace key and the buyer's typical price, for "Choose items". */
    venue: string;
    target: number | null;
    /** QR code (SVG) to that shelf on Todd's own site, with the code filled in. */
    qrSvg: string | null;
  } | null;
  /** The published journal post every item came from, when FIA knows it. */
  haul?: { slug: string; title: string; qrSvg: string | null } | null;
  /** Its buyer has several orders going in one package, so part of the
   *  shipping may be owed back (lib/fulfillment/refunds.ts). */
  refund?: { href: string; orders: number; paid: number; refunded: number | null } | null;
  lines: Array<{ id: string; title: string; qty: number; price: number | null; img: string | null; sku: string | null }>;
};

const money = (n: number) => `$${n.toFixed(2)}`;
const parseMoney = (s: string): number | null => {
  const n = Number(s.replace(/[^0-9.]/g, ""));
  return s.replace(/[^0-9.]/g, "") === "" || !Number.isFinite(n) ? null : n;
};

function waitForImages(timeoutMs = 30000): Promise<unknown> {
  const imgs = Array.from(document.images).filter((i) => i.src);
  const loads = imgs
    .filter((i) => !(i.complete && i.naturalWidth > 0))
    .map((i) => new Promise((r) => { i.addEventListener("load", r, { once: true }); i.addEventListener("error", r, { once: true }); }));
  const decodes = imgs.map((i) => (i.decode ? i.decode().catch(() => undefined) : undefined));
  return Promise.race([Promise.all([...loads, ...decodes]), new Promise((r) => setTimeout(r, timeoutMs))]);
}

export function Brand({ which }: { which: "fia" | "tes" | "rnr" }) {
  if (which === "rnr") {
    return (
      <div className="inv-brand inv-brand-tes">
        {/* Black line art made for the thermal printer, same shape as the TES one. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/rnr/invoice-logo.png" alt="" className="inv-logo inv-logo-tes" />
        <div>
          <p className="inv-brand-name">Revelry &amp; Reverence</p>
          <p className="inv-brand-site">revelryandreverence.com</p>
        </div>
      </div>
    );
  }
  return which === "fia" ? (
    <div className="inv-brand inv-brand-fia">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/logo.png" alt="" className="inv-logo" />
      <div>
        <p className="inv-brand-name">Found in Alabama</p>
        <p className="inv-brand-site">foundinalabama.com</p>
      </div>
    </div>
  ) : (
    <div className="inv-brand inv-brand-tes">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/tes/invoice-logo.png" alt="" className="inv-logo inv-logo-tes" />
      <div>
        <p className="inv-brand-name">The Ephemeral State</p>
        <p className="inv-brand-site">theephemeralstate.com</p>
      </div>
    </div>
  );
}

type Story = StoryLine & { qrSvg: string | null };

/** "Want to learn more about how your item was found?" + a QR code. */
function StoryBlock({ story }: { story: Story }) {
  return (
    <>
      {story.qrSvg && <div className="inv-story-qr" dangerouslySetInnerHTML={{ __html: story.qrSvg }} />}
      <div className="inv-story-text">
        <b>{story.head}</b> {story.qrSvg ? story.rest : "Read the stories behind the items we find at"} <b>{JOURNAL_SHOWN}</b>
      </div>
    </>
  );
}

function Invoice({
  inv,
  note,
  story,
  photos,
  onFit,
  force = false,
  onForce,
}: {
  inv: InvoiceData;
  /** Todd's own words to this buyer. */
  note?: string;
  story?: Story | null;
  photos: boolean;
  onFit?: (id: string, fits: boolean) => void;
  /** Todd asked for everything on this one: shrink the rest to make room. */
  force?: boolean;
  onForce?: (id: string, on: boolean) => void;
}) {
  const [prices, setPrices] = useState<Record<string, number | null>>(
    Object.fromEntries(inv.lines.map((l) => [l.id, l.price == null ? null : l.price * l.qty]))
  );
  const [totalOverride, setTotalOverride] = useState<number | null>(null);
  // Any missing line price leaves the total blank (red $) so it gets noticed.
  const all = Object.values(prices);
  const computed = all.every((p) => p != null)
    ? (all as number[]).reduce((a, b) => a + b, 0) + (inv.shipping ?? 0) + (inv.salesTax ?? 0) + (inv.buyerFee ?? 0) - (inv.discount ?? 0)
    : null;
  const total = totalOverride ?? computed;

  // The coupon line names the store the buyer is pitched. With two stores
  // it names the other one too; once Revelry & Reverence is live there are
  // three, and the line says "and our sister shops" instead.
  const mainSite =
    inv.coupon?.site === "tes" ? "theephemeralstate.com" : inv.coupon?.site === "rnr" ? "revelryandreverence.com" : "foundinalabama.com";
  const alsoAt = SITES.rnr.live
    ? "and our sister shops"
    : `or ${mainSite === "theephemeralstate.com" ? "foundinalabama.com" : "theephemeralstate.com"}`;

  // The code prints only when it fits in the room left on the last label.
  // When the traditional box (with the QR code) doesn't fit, the same box
  // prints without the QR code, like the DYMO coupon label; then with tighter
  // spacing, then without the stock line, then as the small box; then the
  // code is left off (planCouponLayout has the exact order).
  const hasQr = !!inv.coupon?.qrSvg;
  const bodyRef = useRef<HTMLDivElement>(null);
  const footerRef = useRef<HTMLDivElement>(null);
  const qrRef = useRef<HTMLDivElement>(null);
  const plainRef = useRef<HTMLDivElement>(null);
  const smallRef = useRef<HTMLDivElement>(null);
  const weBuyRef = useRef<HTMLParagraphElement>(null);
  const storyRef = useRef<HTMLDivElement>(null);
  const storyKey = story ? `${story.slug ?? "general"}` : "";
  const [layout, setLayout] = useState<CouponLayout & { weBuy: boolean; story: boolean }>({
    box: inv.coupon ? (hasQr ? "qr" : "plain") : "none",
    stock: true,
    snug: false,
    footer: !inv.coupon,
    weBuy: false,
    story: false,
  });
  const fits = layout.box !== "none";
  // "Make it all fit": how far this invoice has been shrunk (ROOM_STEPS), or
  // that the pieces go on their own label. Anything that changes what is on
  // the label starts it over from the normal size.
  const roomKey = JSON.stringify([force, photos, inv.weBuy?.url, prices, note, storyKey]);
  const [room, setRoom] = useState({ key: roomKey, step: 0, extra: false, noStory: false });
  // noStory: the haul story line is given up before using another label.
  const { step, extra, noStory } = room.key === roomKey && force ? room : { step: 0, extra: false, noStory: false };
  useEffect(() => {
    if (inv.coupon) onFit?.(inv.id, fits);
  }, [fits, inv.id, inv.coupon, onFit]);
  useLayoutEffect(() => {
    if ((!inv.coupon && !inv.weBuy && !storyKey) || !bodyRef.current) return;
    const measure = () => {
      const label = LABEL_CONTENT_IN * 96;
      // Every candidate stays in the layout (the ones not chosen are absolute
      // and invisible, at the same width), so these heights don't depend on
      // the current choice. Each height includes the element's top margin.
      // Exact heights: whole-pixel ones (offsetHeight) rounded a box 1px
      // differently with and without a line, which could flip it back and forth.
      const tall = (el: HTMLElement) => el.getBoundingClientRect().height;
      const outer = (el: HTMLElement | null) => (el ? tall(el) + (parseFloat(getComputedStyle(el).marginTop) || 0) : 0);
      const ft = footerRef.current;
      const footerH = outer(ft);
      const body = tall(bodyRef.current!) + (ft && ft.classList.contains("inv-footer-skip") ? footerH : 0);
      // A box without its stock line, and what the stock line adds.
      const box = (el: HTMLElement | null): [number, number] => {
        if (!el) return [0, 0];
        const st = el.querySelector<HTMLElement>(".inv-coupon-stock");
        // Without the stock line the "Good at …" line above it is shorter too
        // (often one line instead of two). Leaving that out made a box that
        // was a few px from fitting flip the stock line on and off forever.
        const long = outer(el.querySelector<HTMLElement>(".inv-coupon-sites-long"));
        const stockH = st ? outer(st) + Math.max(0, long - outer(el.querySelector<HTMLElement>(".inv-coupon-sites-short"))) : 0;
        const stockInFlow = !!st && !st.classList.contains("inv-stock-skip");
        const snugNow = el.classList.contains("inv-coupon-snug");
        const cents = (n: number) => Math.round(n * 100) / 100;
        return [cents(outer(el) - (stockInFlow ? stockH : 0) + (snugNow ? SNUG_SAVES_PX : 0)), cents(stockH)];
      };
      const [qrPx, qrStockPx] = box(qrRef.current);
      const [plainPx, plainStockPx] = box(plainRef.current);
      const sizes = {
        bodyPx: body,
        footerPx: footerH,
        labelPx: label,
        qrPx,
        qrStockPx,
        plainPx,
        plainStockPx,
        snugSavesPx: SNUG_SAVES_PX,
        smallPx: outer(smallRef.current),
        weBuyPx: outer(weBuyRef.current),
        storyPx: outer(storyRef.current),
      };
      let next = planInvoiceExtras(sizes);
      if (force) {
        const f = planForced(noStory ? { ...sizes, storyPx: 0 } : sizes, step);
        next = f.layout;
        if (!extra && f.result === "tighter") setRoom({ key: roomKey, step: step + 1, extra: false, noStory });
        if (!extra && f.result === "extra") setRoom(sizes.storyPx > 0 && !noStory ? { key: roomKey, step: 0, extra: false, noStory: true } : { key: roomKey, step: 0, extra: true, noStory: false });
      }
      setLayout((prev) =>
        prev.box === next.box && prev.stock === next.stock && prev.snug === next.snug && prev.footer === next.footer && prev.weBuy === next.weBuy && prev.story === next.story
          ? prev
          : next
      );
    };
    measure();
    // Measure again whenever anything changes size: a photo loading, the web
    // font arriving after the first paint, a price edit that wraps a line.
    const imgs = Array.from(bodyRef.current.querySelectorAll("img"));
    imgs.forEach((i) => i.addEventListener("load", measure));
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    [bodyRef.current, qrRef.current, plainRef.current, smallRef.current].forEach((el) => el && ro?.observe(el));
    return () => {
      imgs.forEach((i) => i.removeEventListener("load", measure));
      ro?.disconnect();
    };
  }, [inv.coupon, inv.weBuy, inv.alabama, photos, prices, force, step, extra, noStory, roomKey, note, storyKey]);

  const allBut = noStory ? "Everything but the haul story line fits" : "Everything fits";
  // What the automatic fit left off this label.
  const leftOff =
    (!!inv.coupon && (layout.box === "none" || layout.box === "small" || (hasQr && layout.box !== "qr") || (!!inv.coupon.stock && !layout.stock))) ||
    (!!inv.weBuy && !layout.weBuy) ||
    (!!story && !layout.story);

  // The traditional box, with the QR code or (like the DYMO label) without.
  const bigBox = (kind: "qr" | "plain") => {
    const c = inv.coupon!;
    const on = layout.box === kind;
    const stockOn = !!c.stock && (!on || layout.stock);
    return (
      <div
        ref={kind === "qr" ? qrRef : plainRef}
        className={`inv-coupon ${on ? "" : "inv-coupon-skip"} ${kind === "qr" ? "inv-coupon-withqr" : ""} ${on && layout.snug ? "inv-coupon-snug" : ""}`}
      >
        {/* The thank-you lives here now, across the full width of the box
            (the footer line prints only when no code does). */}
        <p className="inv-coupon-head">Thank you! {c.percent}% OFF your next order</p>
        <div className="inv-coupon-row">
        {kind === "qr" && <div className="inv-coupon-qr" dangerouslySetInnerHTML={{ __html: c.qrSvg! }} />}
        <div className="inv-coupon-text">
          <p className="inv-coupon-code">{c.code}</p>
          {/* Both wordings stay in the layout (one hidden) so both can be measured. */}
          {c.stock && (
            <p className={`inv-coupon-sites inv-coupon-sites-long ${stockOn ? "" : "inv-stock-skip"}`}>
              Good at {mainSite} {alsoAt}
            </p>
          )}
          <p className={`inv-coupon-sites inv-coupon-sites-short ${stockOn ? "inv-stock-skip" : ""}`}>
            {mainSite} {alsoAt}
          </p>
          {c.stock && <p className={`inv-coupon-stock ${stockOn ? "" : "inv-stock-skip"}`}>{c.stock}</p>}
          <p className="inv-coupon-fine">
            {kind === "qr" ? "Scan, or enter the code at checkout" : "Enter the code at checkout"} · one use · good through {c.expires}
          </p>
        </div>
        </div>
      </div>
    );
  };

  return (
    <div className="invoice">
      <div
        ref={bodyRef}
        className={step > 0 ? "inv-room" : undefined}
        style={step > 0 ? ({ "--k": ROOM_STEPS[step] } as CSSProperties) : undefined}
      >
      <div className={`inv-brands ${inv.brand === "both" ? (SITES.rnr.live ? "inv-brands-three" : "") : "inv-brands-single"}`}>
        {inv.brand === "rnr" ? (
          <Brand which="rnr" />
        ) : inv.brand === "both" && SITES.rnr.live ? (
          // A marketplace order: all three shops, since the coupon may be
          // for any of them. Logo over name over site, in three columns.
          <>
            <Brand which="tes" />
            <Brand which="rnr" />
            <Brand which="fia" />
          </>
        ) : (
          <>
            {inv.brand !== "fia" && <Brand which="tes" />}
            {inv.brand !== "tes" && <Brand which="fia" />}
          </>
        )}
      </div>
      <div className="inv-saleline">
        <span>
          Sold on <b>{inv.venue}</b>
          {inv.buyer && (
            <>
              {" "}to <b>{inv.buyer}</b>
            </>
          )}
        </span>
        <span>{inv.date}</span>
      </div>
      {inv.orderId && <div className="inv-saleline">Order {inv.orderId}</div>}
      {inv.shipTo && <div className="inv-shipto">Ship to {inv.shipTo}</div>}
      {inv.alabama && (
        <div className="inv-al">
          <span className="inv-al-head">★ Alabama Neighbor ★</span>
          <span className="inv-al-sub">Thanks for buying from a fellow Alabamian!</span>
        </div>
      )}
      <div className="inv-lines">
        {inv.lines.map((l) => (
          <div key={l.id} className="inv-line">
            {photos &&
              (l.img ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={l.img} alt="" className="inv-thumb" loading="eager" />
              ) : null)}
            <div className="inv-line-text">
              <p className="inv-title">{l.title}</p>
              {(l.qty > 1 || l.sku) && (
                <p className="inv-qty">
                  {l.sku && <span className="inv-sku">Bin {l.sku}</span>}
                  {l.sku && l.qty > 1 && " · "}
                  {l.qty > 1 && `Qty ${l.qty}`}
                </p>
              )}
            </div>
            <span
              className={`inv-line-price ${prices[l.id] == null ? "price-missing" : ""}`}
              contentEditable
              suppressContentEditableWarning
              spellCheck={false}
              title="Click to edit"
              onBlur={(e) => {
                const v = parseMoney(e.currentTarget.textContent ?? "");
                setPrices((p) => ({ ...p, [l.id]: v }));
                setTotalOverride(null);
                e.currentTarget.textContent = v == null ? "$" : money(v);
              }}
            >
              {prices[l.id] == null ? "$" : money(prices[l.id]!)}
            </span>
          </div>
        ))}
      </div>
      {inv.shipping != null && (
        <div className="inv-saleline">
          <span>Shipping</span>
          <span>{inv.shipping === 0 ? "Free" : money(inv.shipping)}</span>
        </div>
      )}
      {inv.buyerFee != null && inv.buyerFee > 0 && (
        <div className="inv-saleline">
          <span>Buyer protection fee</span>
          <span>{money(inv.buyerFee)}</span>
        </div>
      )}
      {inv.discount != null && inv.discount > 0 && (
        <div className="inv-saleline">
          <span>Code discount</span>
          <span>−{money(inv.discount)}</span>
        </div>
      )}
      {inv.salesTax != null && inv.salesTax > 0 && (
        <div className="inv-saleline">
          <span>
            Sales tax{inv.taxNote && <span className="inv-note"> ({inv.taxNote})</span>}
          </span>
          <span>{money(inv.salesTax)}</span>
        </div>
      )}
      <div className="inv-total">
        <span className="inv-total-label">Total</span>
        <span
          key={String(computed)}
          className={`inv-price ${total == null ? "price-missing" : ""}`}
          contentEditable
          suppressContentEditableWarning
          spellCheck={false}
          title="Click to edit"
          onBlur={(e) => {
            const v = parseMoney(e.currentTarget.textContent ?? "");
            setTotalOverride(v);
            e.currentTarget.textContent = v == null ? (computed == null ? "$" : money(computed)) : money(v);
          }}
        >
          {total == null ? "$" : money(total)}
        </span>
      </div>
      {note && <p className="inv-buyer-note">{note}</p>}
      <div ref={footerRef} className={`inv-footer ${layout.footer ? "" : "inv-footer-skip"}`}>
        {inv.brand === "tes"
          ? "Thank you for supporting The Ephemeral State!"
          : inv.brand === "fia"
            ? "Thank you for supporting Found in Alabama!"
            : inv.brand === "rnr"
            ? "Thank you for supporting Revelry & Reverence!"
            : "Thank you for supporting our small businesses!"}
      </div>
      </div>
      {/* No size was small enough: everything below starts one more label. */}
      {extra && (
        <div className="inv-next-label">
          <span className="no-print">prints on one more label</span>
        </div>
      )}
      {inv.weBuy && (
        <p ref={weBuyRef} className={`inv-webuy ${layout.weBuy ? "" : "inv-coupon-skip"}`}>
          {inv.weBuy.text} · <b>{inv.weBuy.url}</b>
        </p>
      )}
      {inv.coupon && hasQr && bigBox("qr")}
      {inv.coupon && bigBox("plain")}
      {inv.coupon && (
        <div ref={smallRef} className={`inv-coupon inv-coupon-sm ${layout.box === "small" ? "" : "inv-coupon-skip"}`}>
          <p className="inv-coupon-sm-head">Thank you! {inv.coupon.percent}% OFF your next order</p>
          <p className="inv-coupon-code">{inv.coupon.code}</p>
          <p className="inv-coupon-sm-fine">
            {mainSite} {alsoAt} · enter at checkout · one use · good through {inv.coupon.expires}
          </p>
        </div>
      )}
      {story && (
        <div ref={storyRef} className={`inv-story ${layout.story ? "" : "inv-coupon-skip"}`}>
          <StoryBlock story={story} />
        </div>
      )}
      {inv.coupon && !fits && (
        <p className="no-print inv-coupon-note">
          No room for the coupon code on this label — it will be left off.{" "}
          <a href={`/admin/labels/coupon?ship=${inv.id}`} target="_blank" rel="noopener noreferrer">
            Print it on a DYMO label
          </a>
        </p>
      )}
      {!force && leftOff && (
        <p className="no-print inv-room-ctl">
          <button type="button" onClick={() => onForce?.(inv.id, true)} title="Shrink the rest of this invoice so nothing is left off. Only this invoice changes.">
            Make it all fit
          </button>
        </p>
      )}
      {force && (
        <p className="no-print inv-room-ctl">
          {extra
            ? "Too much to shrink onto this label, so the rest prints on one more."
            : step === 0
              ? `${allBut} at the normal size.`
              : step === 1
                ? `${allBut}: spacing, logos and photos made smaller.`
                : `${allBut}: order details printed at ${Math.round(ROOM_STEPS[step] * 100)}% size.`}{" "}
          <button type="button" onClick={() => onForce?.(inv.id, false)}>
            Undo
          </button>
        </p>
      )}
      {inv.weBuy && !layout.weBuy && <p className="no-print inv-coupon-note inv-note-quiet">No room for the &ldquo;{inv.weBuy.text}&rdquo; line.</p>}
      {story && !layout.story && !noStory && <p className="no-print inv-coupon-note inv-note-quiet">No room for the haul story line.</p>}
      {inv.coupon &&
        fits &&
        (() => {
          const left = [
            hasQr && layout.box !== "qr" && "the QR code",
            inv.coupon.stock && !layout.stock && "the stock line",
          ].filter(Boolean);
          if (!left.length && layout.box !== "small") return null;
          return (
            <p className="no-print inv-coupon-note">
              Tight on room: the code prints{layout.box === "small" ? " in the small box" : ""}
              {left.length > 0 && ` without ${left.length > 2 ? `${left.slice(0, -1).join(", ")} or ${left[left.length - 1]}` : left.join(" or ")}`}.{" "}
              <a href={`/admin/labels/coupon?ship=${inv.id}`} target="_blank" rel="noopener noreferrer">
                DYMO label
              </a>
            </p>
          );
        })()}
    </div>
  );
}

/**
 * The second label for a marketplace package: follow us there (with a QR
 * code to our page on that marketplace), a few items from the shelf page one recommends,
 * and the We buy line with room to be read. Text only unless photos are
 * ticked. When it prints, page one leaves its own We buy line off.
 */
/** The eBay heart, drawn large enough to read on a thermal label. */
function heartBig(text: string) {
  const parts = text.split("♡");
  return parts.map((t, i) => (
    <Fragment key={i}>
      {t}
      {i < parts.length - 1 && <span className="inv-p2-heart">♡</span>}
    </Fragment>
  ));
}

function SecondPage({ inv, photos, items, picked, story }: { inv: InvoiceData; photos: boolean; items: Page2Item[]; /** How many of `items` Todd chose (they come first). */ picked: number; story: Story | null }) {
  const p2 = inv.page2!;
  // Keep everything on ONE label. Measure what the label needs; if it is
  // taller than a label prints, squeeze a step and measure again:
  //   1 = tighter spacing and smaller photos, then one fewer item per step.
  // (Before this, photos pushed the We buy line onto a third label.)
  const ref = useRef<HTMLDivElement>(null);
  const [squeeze, setSqueeze] = useState(0);
  const maxSqueeze = 1 + Math.max(0, items.length - 1);
  const shown = items.slice(0, Math.max(1, items.length - Math.max(0, squeeze - 1)));
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const kids = (Array.from(el.children) as HTMLElement[]).filter((k) => !k.classList.contains("no-print"));
      const gap = parseFloat(getComputedStyle(el).rowGap) || 0;
      const need = kids.reduce((h, k) => h + k.offsetHeight, 0) + gap * Math.max(0, kids.length - 1);
      if (need > LABEL_CONTENT_IN * 96 - P2_SAFETY_PX) setSqueeze((q) => (q < maxSqueeze ? q + 1 : q));
    };
    measure();
    // Web fonts can land after the first measure and make lines taller.
    let live = true;
    document.fonts?.ready.then(() => live && measure()).catch(() => {});
    return () => {
      live = false;
    };
  }, [squeeze, maxSqueeze, photos, shown.length]);
  return (
    <div ref={ref} className={`invoice inv-p2${squeeze > 0 ? " inv-p2-tight" : ""}`}>
      <p className="inv-p2-thanks">Thank you{inv.buyer ? `, ${inv.buyer}` : ""}!</p>
      <div className="inv-p2-save">
        <p className="inv-p2-save-head">{p2.pitch.head}</p>
        <div className="inv-p2-save-row">
          {p2.qrSvg && <div className="inv-p2-qr" dangerouslySetInnerHTML={{ __html: p2.qrSvg }} />}
          <div className="inv-p2-save-text">
            <p className="inv-p2-save-how">{heartBig(p2.pitch.how)}</p>
            <p className="inv-p2-save-why">{p2.pitch.why}</p>
          </div>
        </div>
      </div>
      {items.length > 0 && (
        <div className="inv-p2-more">
          <p className="inv-p2-more-head">More from the same shelf</p>
          {shown.map((it, i) => (
            <div key={i} className="inv-p2-item">
              {photos && it.img && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={it.img} alt="" className="inv-thumb" />
              )}
              <span className="inv-p2-item-title">{it.title}</span>
              {it.price && <span className="inv-p2-item-price">${it.price}</span>}
            </div>
          ))}
        </div>
      )}
      <p className="inv-p2-where">
        {items.length > 0 ? `Find these in ${p2.pitch.place}, or at ` : `Shop ${p2.pitch.place}, or `}
        <b>{p2.domain}</b>
        {inv.coupon ? (
          <>
            , where code <b>{inv.coupon.code}</b> takes {inv.coupon.percent}% off
          </>
        ) : null}
        .{p2.stock ? ` ${p2.stock}.` : ""}
      </p>
      {story && (
        <div className="inv-story">
          <StoryBlock story={story} />
        </div>
      )}
      {inv.weBuy && (
        <p className="inv-p2-webuy">
          {inv.weBuy.text}
          <br />
          <b>{inv.weBuy.url}</b>
        </p>
      )}
      {shown.length < picked && (
        <p className="no-print inv-p2-short">
          Only {shown.length} of your {picked} items fit on this label.
        </p>
      )}
    </div>
  );
}

/** Slack kept under the label's printable height, for printer rounding. */
const P2_SAFETY_PX = 8;

/** Invoices set to "Make it all fit", newest last; remembered on this computer. */
const FORCE_KEY = "fia.invoices.makeRoom";
const FORCE_KEEP = 300;

const OPTIONS_KEY = "fia.invoices.options";
const STORY_KEY = "fia.invoices.story";
const NO_SOLD: ReadonlySet<string> = new Set();

const PAGE2_KEY = "fia.invoices.ebayPage2";
const PAGE2_PHOTOS_KEY = "fia.invoices.ebayPage2Photos";

/** What .inv-coupon-snug takes off the plain box: 8px less top margin and
 *  4px less padding top and bottom (keep in step with the CSS below). */
const SNUG_SAVES_PX = 16;

/** Printable height of a 4 × 6 label: 6in less the 0.15in @page margins. */
const LABEL_CONTENT_IN = 6 - 0.3;

const NO_LINES: WeBuyLine[] = [];

/** Who chose a package's items, what for, and whether it's a guess. */
export type ShelfMatchInfo = { by: "rules" | "ai"; about: string | null; sure: boolean };

const AI_MATCH_KEY = "fia.invoices.aiMatch";
const AI_MATCH_AT_ONCE = 4;
const AI_MATCH_WAIT_MS = 45_000;

/** The AI's items for each package that has a second label and none saved
 *  yet, a few at a time. A package it can't do keeps the list it came with. */
function useAiMatches(invoices: InvoiceData[], wanted: (i: InvoiceData) => boolean) {
  const [found, setFound] = useState<Record<string, { items: Page2Item[]; match: ShelfMatchInfo }>>({});
  const [waiting, setWaiting] = useState<ReadonlySet<string>>(new Set());
  const [failed, setFailed] = useState(0);
  const asked = useRef(new Set<string>());
  const queue = useRef<string[]>([]);
  const running = useRef(0);
  const need = invoices.filter((i) => i.page2?.match && i.page2.match.by !== "ai" && wanted(i)).map((i) => i.id).join(",");
  useEffect(() => {
    const fresh = need.split(",").filter((id) => id && !asked.current.has(id));
    if (!fresh.length) return;
    for (const id of fresh) asked.current.add(id);
    queue.current.push(...fresh);
    setWaiting((w) => new Set([...Array.from(w), ...fresh]));
    const next = async () => {
      const id = queue.current.shift();
      if (!id) return;
      running.current++;
      const stop = new AbortController();
      const timer = setTimeout(() => stop.abort(), AI_MATCH_WAIT_MS);
      try {
        const res = await fetch("/api/admin/ship", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "shelf_match", id }),
          signal: stop.signal,
        });
        const m = res.ok ? (await res.json())?.match : null;
        if (Array.isArray(m?.items) && m.items.length) setFound((f) => ({ ...f, [id]: { items: m.items, match: { by: "ai", about: m.about ?? null, sure: m.sure === true } } }));
        else setFailed((n) => n + 1);
      } catch {
        setFailed((n) => n + 1);
      } finally {
        clearTimeout(timer);
        running.current--;
        setWaiting((w) => new Set(Array.from(w).filter((x) => x !== id)));
        void next();
      }
    };
    while (running.current < AI_MATCH_AT_ONCE && queue.current.length) void next();
  }, [need]);
  return { found, waiting, failed };
}

export function InvoiceSheets({ invoices, journalQr = null, weBuyLines = NO_LINES }: { /** The stores buying now, for the per-invoice choice. */ weBuyLines?: WeBuyLine[]; invoices: InvoiceData[]; /** QR code (SVG) to the general journal page. */ journalQr?: string | null }) {
  const [photos, setPhotos] = useState(true);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  // On by default; the choice is remembered on this computer.
  const [pickSorted, setPickSorted] = useState(true);
  useEffect(() => {
    try {
      if (localStorage.getItem(PICK_ORDER_KEY) === "0") setPickSorted(false);
    } catch {}
  }, []);
  // The marketplace second label: off unless ticked; remembered on this computer.
  const [page2On, setPage2On] = useState(false);
  const [page2Photos, setPage2Photos] = useState(false);
  useEffect(() => {
    try {
      if (localStorage.getItem(PAGE2_KEY) === "1") setPage2On(true);
      if (localStorage.getItem(PAGE2_PHOTOS_KEY) === "1") setPage2Photos(true);
    } catch {}
  }, []);
  // Per invoice: print everything, shrinking the rest of that one label.
  const [forced, setForced] = useState<string[]>([]);
  useEffect(() => {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(FORCE_KEY) ?? "[]");
      if (Array.isArray(saved)) setForced(saved.filter((x): x is string => typeof x === "string"));
    } catch {}
  }, []);
  const onForce = (id: string, on: boolean) => {
    const next = [...forced.filter((x) => x !== id), ...(on ? [id] : [])].slice(-FORCE_KEEP);
    setForced(next);
    try {
      localStorage.setItem(FORCE_KEY, JSON.stringify(next));
    } catch {}
  };
  const remember = (key: string, on: boolean) => {
    try {
      localStorage.setItem(key, on ? "1" : "0");
    } catch {}
  };
  // Per invoice: second label, chosen items, a note, the haul story line.
  const [options, setOptions] = useState<Record<string, InvoiceOptions>>({});
  const [storyMode, setStoryMode] = useState<StoryMode>("haul");
  const [sold, setSold] = useState<Record<string, ReadonlySet<string>>>({});
  useEffect(() => {
    try {
      const m = localStorage.getItem(STORY_KEY);
      if (m === "haul" || m === "general" || m === "off") setStoryMode(m);
      const saved = cleanOptions(JSON.parse(localStorage.getItem(OPTIONS_KEY) ?? "{}"));
      setOptions(saved);
      // A pick that sold since it was chosen gives its place to the
      // automatic list. If the check fails, the picks stay as they are.
      for (const i of invoices) {
        const ids = (saved[i.id]?.picks ?? []).flatMap((p) => (p.id ? [p.id] : []));
        if (!ids.length || !i.page2) continue;
        fetch("/api/admin/ship", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "page2_live", venue: i.page2.venue, ids }),
        })
          .then((r) => (r.ok ? r.json() : null))
          .then((r) => {
            if (!Array.isArray(r?.live)) return;
            const gone = ids.filter((x) => !r.live.includes(x));
            if (gone.length) setSold((s) => ({ ...s, [i.id]: new Set(gone) }));
          })
          .catch(() => {});
      }
    } catch {}
  }, [invoices]);
  const chosenTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const setOption = (id: string, patch: Partial<InvoiceOptions>) => {
    const next = withOption(options, id, patch);
    setOptions(next);
    // Hand-picked items also go to FIA, beside what was offered, so later
    // matches can learn from them. A failure costs nothing here.
    if ("picks" in patch) {
      const auto = (found[id]?.items ?? invoices.find((i) => i.id === id)?.page2?.items ?? []).slice(0, PICK_LIMIT);
      clearTimeout(chosenTimers.current[id]);
      chosenTimers.current[id] = setTimeout(() => {
        fetch("/api/admin/ship", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "shelf_chosen", id, shown: auto, chosen: next[id]?.picks ?? [] }),
          keepalive: true,
        }).catch(() => {});
      }, 1500);
    }
    try {
      localStorage.setItem(OPTIONS_KEY, JSON.stringify(next));
    } catch {}
  };
  const hasPage2 = (i: InvoiceData) => !!i.page2 && (options[i.id]?.page2 ?? page2On);
  // AI matching: on unless turned off; remembered on this computer. Nothing
  // is asked until the saved choices have loaded.
  const [aiMatch, setAiMatch] = useState<boolean | null>(null);
  useEffect(() => {
    try {
      setAiMatch(localStorage.getItem(AI_MATCH_KEY) !== "0");
    } catch {
      setAiMatch(true);
    }
  }, []);
  const { found, waiting, failed } = useAiMatches(invoices, (i) => aiMatch === true && hasPage2(i) && (options[i.id]?.picks?.length ?? 0) < PICK_LIMIT);
  const page2Able = invoices.filter((i) => i.page2).length;
  const page2Count = invoices.filter(hasPage2).length;
  const storyFor = (i: InvoiceData): Story | null => {
    const line = storyLine(options[i.id]?.story ?? storyMode, i.haul?.slug ?? null, i.lines.reduce((n, l) => n + l.qty, 0));
    return line && { ...line, qrSvg: line.slug ? i.haul?.qrSvg ?? null : journalQr };
  };
  const choosePickSorted = (on: boolean) => {
    setPickSorted(on);
    try {
      localStorage.setItem(PICK_ORDER_KEY, on ? "1" : "0");
    } catch {}
  };
  const shown = useMemo(
    () => (pickSorted ? [...invoices].sort((a, b) => a.pickRank - b.pickRank) : invoices),
    [invoices, pickSorted]
  );
  const missing = invoices.filter((i) => i.lines.some((l) => l.price == null)).length;
  const alabamaCount = invoices.filter((i) => i.alabama).length;
  // COUPON-4: which codes won't fit on their invoice (measured per label).
  const [noRoom, setNoRoom] = useState<Set<string>>(new Set());
  const onFit = useCallback((id: string, fits: boolean) => {
    setNoRoom((s) => {
      if (fits === !s.has(id)) return s;
      const n = new Set(s);
      if (fits) n.delete(id);
      else n.add(id);
      return n;
    });
  }, []);
  // One shipping refund link per package, not per order.
  const refunds = Array.from(new Map(invoices.flatMap((i) => (i.refund ? [[i.refund.href, { ...i.refund, buyer: i.buyer ?? "buyer" }] as const] : []))).values());
  const withCode = invoices.filter((i) => i.coupon).map((i) => i.id);
  const couponHref = (ids: string[]) => `/admin/labels/coupon?ship=${ids.join(",")}`;

  const matching = aiMatch ? invoices.filter((i) => waiting.has(i.id) && hasPage2(i)).length : 0;

  async function print() {
    setBusy(true);
    try {
      await waitForImages();
      const res = await fetch("/api/admin/ship", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "invoice_printed", ids: invoices.map((i) => i.id) }),
      });
      setNote(res.ok ? null : "Couldn't record these invoices (printing anyway).");
    } catch {
      setNote("Couldn't record these invoices (printing anyway).");
    } finally {
      setBusy(false);
    }
    window.print();
  }

  return (
    <div className="inv-page">
      <style>{INVOICE_CSS}</style>
      <div className="no-print inv-toolbar">
        <div>
          <b>Invoices</b> · {invoices.length} label{invoices.length === 1 ? "" : "s"}
          {missing > 0 && <span className="inv-warn"> · {missing} with a missing price (red $ — click to type it)</span>}
          {alabamaCount > 0 && (
            <span className="inv-al-count"> · ★ {alabamaCount} to Alabama — add a Found in Alabama sticker</span>
          )}
        </div>
        <label>
          <input type="checkbox" checked={photos} onChange={(e) => setPhotos(e.target.checked)} /> Photos
        </label>
        <label title="Print the labels in the same order as the pick list for these packages, so they come off the printer already sorted.">
          <input type="checkbox" checked={pickSorted} onChange={(e) => choosePickSorted(e.target.checked)} /> Pick list order
        </label>
        <label title="A line and QR code to the story behind the items: the package's own haul when FIA knows it, or the general journal page. Each invoice can differ.">
          Haul story{" "}
          <select
            value={storyMode}
            onChange={(e) => {
              setStoryMode(e.target.value as StoryMode);
              try {
                localStorage.setItem(STORY_KEY, e.target.value);
              } catch {}
            }}
          >
            <option value="haul">Its own haul</option>
            <option value="general">General page</option>
            <option value="off">Off</option>
          </select>
        </label>
        {page2Able > 0 && (
          <>
            <label title="Print a second label for each marketplace package (eBay, Depop, Poshmark, Mercari, Whatnot, HipPostcard): follow us there, a few items from the same shelf, and the We buy line.">
              <input
                type="checkbox"
                checked={page2On}
                onChange={(e) => {
                  setPage2On(e.target.checked);
                  remember(PAGE2_KEY, e.target.checked);
                }}
              />{" "}
              2nd page{page2Count > 0 ? ` (+${page2Count} label${page2Count === 1 ? "" : "s"})` : ""}
            </label>
            {page2Count > 0 && (
              <label title="Small photos beside the items on the second label. Try a test print: photos are coarse on the Zebra.">
                <input
                  type="checkbox"
                  checked={page2Photos}
                  onChange={(e) => {
                    setPage2Photos(e.target.checked);
                    remember(PAGE2_PHOTOS_KEY, e.target.checked);
                  }}
                />{" "}
                with photos
              </label>
            )}
            {page2Count > 0 && (
              <label title="AI reads what each buyer bought and chooses the four items under More from the same shelf. Off: matching words, places and collecting fields only.">
                <input
                  type="checkbox"
                  checked={aiMatch === true}
                  onChange={(e) => {
                    setAiMatch(e.target.checked);
                    remember(AI_MATCH_KEY, e.target.checked);
                  }}
                />{" "}
                AI matching
              </label>
            )}
          </>
        )}
        <button type="button" onClick={print} disabled={busy || matching > 0 || !invoices.length}>
          {busy ? "Loading photos…" : matching > 0 ? `Matching items… (${matching} left)` : "Print"}
        </button>
        {withCode.length > 0 && (
          <span className="inv-dymo">
            Coupon labels (DYMO):{" "}
            {noRoom.size > 0 && (
              <>
                <a href={couponHref(Array.from(noRoom))} target="_blank" rel="noopener noreferrer">
                  {noRoom.size} that don&apos;t fit
                </a>
                {" · "}
              </>
            )}
            <a href={couponHref(withCode)} target="_blank" rel="noopener noreferrer">
              all {withCode.length}
            </a>
          </span>
        )}
        {refunds.length > 0 && (
          <span className="inv-dymo">
            Shipping refund:{" "}
            {refunds.map((r, i) => (
              <Fragment key={r.href}>
                {i > 0 && " · "}
                <a href={r.href} target="_blank" rel="noopener noreferrer" title="Work out the shipping refund for orders going in one package, and print a label for it">
                  {r.buyer}
                </a>{" "}
                ({r.refunded != null ? `${money(r.refunded)} on file` : `${r.orders} orders, ${money(r.paid)} paid`})
              </Fragment>
            ))}
          </span>
        )}
        {note && <span>{note}</span>}
        {failed > 0 && matching === 0 && (
          <span className="inv-warn">
            AI matching didn&apos;t answer for {failed} invoice{failed === 1 ? "" : "s"}; {failed === 1 ? "it has" : "they have"} the automatic items.
          </span>
        )}
      </div>
      <p className="no-print inv-hint">
        Zebra TLP 2844 · portrait · paper 4 × 6 in · scale 100% · headers and footers off. Prices are what the sale
        recorded; if you took an offer, click a price to change it.
      </p>
      {!invoices.length && <p className="no-print inv-hint">No packages selected.</p>}
      {shown.map((came) => {
        const ai = aiMatch ? found[came.id] : undefined;
        const given = ai && came.page2 ? { ...came, page2: { ...came.page2, ...ai } } : came;
        const o = options[given.id] ?? {};
        const inv = { ...given, weBuy: chosenWeBuy(o.weBuy, given.weBuy, weBuyLines) };
        const second = hasPage2(inv);
        const story = storyFor(inv);
        const gone = sold[inv.id] ?? NO_SOLD;
        const picks = o.picks ?? [];
        const items = inv.page2 ? mergePicks(picks, inv.page2.items, gone) : [];
        const picked = picks.filter((p) => !p.id || !gone.has(p.id)).length;
        return (
          <Fragment key={inv.id}>
            <OptionsBar inv={given} weBuyLines={weBuyLines} options={o} second={second} storyMode={storyMode} sold={gone} matching={aiMatch === true && waiting.has(inv.id)} onChange={(patch) => setOption(inv.id, patch)} />
            {/* With a second label, "We buy" and the haul story are there, not twice. */}
            <Invoice
              inv={second && inv.weBuy ? { ...inv, weBuy: null } : inv}
              note={o.note?.trim() || undefined}
              story={second ? null : story}
              photos={photos}
              onFit={onFit}
              force={forced.includes(inv.id)}
              onForce={onForce}
            />
            {second && (
              <SecondPage
                key={`${page2Photos ? "p" : "t"}|${story?.slug ?? !!story}|${inv.weBuy?.site}|${items.map((x) => x.id ?? x.title).join()}`}
                inv={inv}
                photos={page2Photos}
                items={items}
                picked={picked}
                story={story}
              />
            )}
          </Fragment>
        );
      })}
    </div>
  );
}

export const INVOICE_CSS = `
  .inv-page { background: #e9e5da; padding: 12px 0 40px; font-family: Inter, "Segoe UI", Roboto, Arial, sans-serif; color: #000; }
  .inv-toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 14px; max-width: 760px; margin: 0 auto; padding: 10px 16px;
    background: #faf7f0; border-bottom: 3px solid #fcc419; font-size: 14px; }
  .inv-toolbar button { padding: 7px 20px; border: 0; border-radius: 6px; background: #fcc419; font-weight: 600; cursor: pointer; }
  .inv-toolbar button:disabled { opacity: .5; }
  .inv-warn { color: #b00020; }
  .inv-hint { max-width: 760px; margin: 10px auto 0; padding: 0 16px; font-size: 12.5px; color: #666; }
  .invoice { position: relative; width: 4in; min-height: 6in; margin: 20px auto; padding: 0.15in; background: #fff; color: #000;
    box-shadow: 0 2px 10px rgba(0,0,0,.15); }
  .inv-brands { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; padding-bottom: 8px; border-bottom: 1px solid #000; }
  .inv-brands-single { justify-content: flex-start; }
  .inv-brand { display: flex; align-items: center; gap: 8px; min-width: 0; }
  .inv-brands:not(.inv-brands-single) .inv-brand-fia { flex-direction: row-reverse; text-align: right; }
  .inv-logo { width: 0.55in; height: 0.55in; object-fit: contain; filter: grayscale(1); flex: 0 0 auto; }
  /* Black line art made for the thermal printer (public/tes/invoice-logo.png). */
  .inv-logo-tes { width: 0.95in; height: 0.65in; filter: none; }
  /* Both brands side by side: a slightly smaller TES logo, tighter logo gaps
     and a clear gutter between the two web addresses. */
  .inv-brands:not(.inv-brands-single) { gap: 0.22in; }
  .inv-brands:not(.inv-brands-single) .inv-brand { gap: 5px; }
  .inv-brands:not(.inv-brands-single) .inv-logo-tes { width: 0.8in; height: 0.55in; }
  .inv-brands:not(.inv-brands-single) .inv-brand-site { font-size: 9px; white-space: nowrap; }
  /* Three shops across the top (marketplace orders, once Revelry &
     Reverence is live): each is a centered column, logo over name over
     site, sized so the longest site name fits its third of the label. */
  .inv-brands.inv-brands-three { gap: 0.06in; justify-content: space-between; align-items: flex-end; }
  .inv-brands.inv-brands-three .inv-brand,
  .inv-brands.inv-brands-three .inv-brand-fia { flex: 1 1 0; flex-direction: column; align-items: center; text-align: center; gap: 2px; min-width: 0; }
  .inv-brands.inv-brands-three .inv-logo,
  .inv-brands.inv-brands-three .inv-logo-tes { width: 0.7in; height: 0.42in; }
  .inv-brands.inv-brands-three .inv-brand-name { font-size: 9px; white-space: nowrap; }
  .inv-brands.inv-brands-three .inv-brand-site { margin-top: 1px; font-size: 7.5px; white-space: nowrap; }
  .inv-brand-name { margin: 0; font-size: 12px; font-weight: 700; line-height: 1.2; }
  .inv-brand-site { margin: 2px 0 0; font-size: 10px; }
  .inv-shipto { margin-top: 3px; font-size: 8px; line-height: 1.25; font-weight: 700; color: #000; overflow-wrap: anywhere; }
  /* COUPON-3: the Alabama mark. Black text on white inside a thick border:
     a solid black fill with white letters smears on the Zebra thermal head. */
  .inv-al { display: block; margin-top: 7px; padding: 4px 6px; border: 3px solid #000; border-radius: 4px;
    background: #fff; color: #000; text-align: center; break-inside: avoid; }
  .inv-al-head { display: block; font-family: Arial, Helvetica, sans-serif; font-size: 17px; font-weight: 900;
    letter-spacing: .06em; text-transform: uppercase; line-height: 1.15; color: #000; }
  .inv-al-sub { display: block; margin-top: 1px; font-family: Arial, Helvetica, sans-serif; font-size: 11px;
    font-weight: 700; line-height: 1.2; color: #000; }
  .inv-dymo { font-size: 13px; }
  .inv-dymo a, .inv-coupon-note a { color: inherit; text-decoration: underline; font-weight: 600; }
  .inv-al-count { font-weight: 700; color: #7a4b00; }
  .inv-saleline { display: flex; justify-content: space-between; flex-wrap: wrap; gap: 6px; margin-top: 8px; font-size: 11px; overflow-wrap: anywhere; }
  .inv-note { font-size: 10px; }
  .inv-lines { margin-top: 4px; }
  .inv-line { display: flex; gap: 8px; align-items: center; padding: 8px 0; border-bottom: 1px solid #000; }
  .inv-line:last-child { border-bottom: 0; }
  .inv-thumb { width: 0.5in; height: 0.5in; object-fit: cover; filter: grayscale(1); flex: 0 0 auto; }
  .inv-line-text { flex: 1; min-width: 0; }
  .inv-title { margin: 0; font-size: 12px; font-weight: 600; line-height: 1.3; overflow-wrap: anywhere; }
  .inv-qty { margin: 3px 0 0; font-size: 11px; }
  .inv-sku { font-family: ui-monospace, Menlo, Consolas, monospace; font-weight: 700; font-size: 12px; }
  .inv-line-price, .inv-price { padding: 2px; border: 1px dashed transparent; border-radius: 4px; text-align: right; white-space: nowrap; font-weight: 600; }
  .inv-line-price { min-width: 48px; font-size: 12px; }
  .inv-price { min-width: 65px; font-size: 18px; font-weight: 700; }
  .inv-line-price:hover, .inv-line-price:focus, .inv-price:hover, .inv-price:focus { border-color: #e5a800; outline: none; background: #fff; }
  .price-missing { color: #b00020; }
  .inv-total { display: flex; justify-content: flex-end; align-items: baseline; gap: 8px; margin-top: 10px; padding-top: 7px; border-top: 1px solid #000; }
  .inv-total-label { font-size: 11px; text-transform: uppercase; letter-spacing: .08em; }
  .inv-footer { margin-top: 12px; font-size: 10px; text-align: center; }
  /* "We buy …" line under the footer; lowest priority on the label. */
  .inv-webuy { margin: 6px 0 0; font-size: 10.5px; line-height: 1.25; text-align: center; break-inside: avoid; break-before: avoid; }
  .inv-webuy b { font-weight: 800; }
  .inv-coupon { margin-top: 14px; padding: 8px 6px; border: 3px dashed #000; border-radius: 6px; text-align: center; break-inside: avoid; }
  .inv-coupon p { margin: 0; }
  .inv-coupon-head { font-size: 16px; font-weight: 800; letter-spacing: .02em; }
  .inv-coupon-code { margin: 4px 0 !important; font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 30px; font-weight: 900; letter-spacing: .08em; }
  .inv-coupon-sites { font-size: 11px; font-weight: 700; }
  .inv-coupon-fine { margin-top: 2px !important; font-size: 9.5px; }
  /* kept in the layout (invisible) so it can be re-measured after an edit */
  .inv-coupon-withqr .inv-coupon-row { display: flex; align-items: center; gap: 8px; margin-top: 2px; text-align: left; }
  .inv-coupon-withqr .inv-coupon-text { flex: 1; min-width: 0; text-align: center; }
  .inv-coupon-withqr .inv-coupon-code { margin-top: 0 !important; }
  /* A hidden stock line is measured at the width of its own text column. */
  .inv-coupon-text { position: relative; }
  /* Tighter spacing for the box without the QR code (SNUG_SAVES_PX). */
  .inv-coupon-snug { margin-top: 6px; padding-top: 4px; padding-bottom: 4px; }
  /* Small code box, the last resort before leaving the code off. */
  .inv-coupon-sm { margin-top: 6px; padding: 3px 4px; border-width: 2px; }
  .inv-coupon-sm-head { font-size: 11px; font-weight: 800; letter-spacing: .02em; }
  .inv-coupon-sm .inv-coupon-code { margin: 1px 0 !important; font-size: 20px; letter-spacing: .06em; }
  .inv-coupon-sm-fine { font-size: 8.5px; line-height: 1.2; }
  .inv-footer-skip { position: absolute; left: 0.15in; right: 0.15in; visibility: hidden; }
  .inv-coupon-qr { width: 0.85in; height: 0.85in; flex: 0 0 auto; }
  .inv-coupon-qr svg { width: 100%; height: 100%; display: block; }
  .inv-coupon-stock { margin-top: 3px !important; font-size: 11px; font-weight: 700; line-height: 1.25; }
  .inv-stock-skip { position: absolute; visibility: hidden; left: 0; right: 0; }
  .inv-coupon-skip { position: absolute; left: 0.15in; right: 0.15in; visibility: hidden; }
  .inv-coupon-note { margin: 8px 0 0; font-size: 11px; color: #b00020; text-align: center; }
  .inv-note-quiet { color: #666; }
  /* Todd's note to the buyer. Windows has Segoe Print and Ink Free. */
  .inv-buyer-note { margin: 10px 0 0; font-family: "Segoe Print", "Bradley Hand", "Ink Free", "Comic Sans MS", cursive; font-size: 14px; font-weight: 700;
    line-height: 1.35; text-align: center; white-space: pre-line; overflow-wrap: anywhere; break-inside: avoid; }
  .inv-room .inv-buyer-note { margin-top: 4px; font-size: calc(13px * var(--k)); line-height: 1.25; }
  /* The haul story line, on page one or the second label. */
  .inv-story { display: flex; align-items: center; justify-content: center; gap: 9px; margin-top: 8px; font-size: 10.5px; line-height: 1.3; break-inside: avoid; }
  .inv-p2 .inv-story { margin-top: 0; }
  .inv-story-qr { width: 0.62in; height: 0.62in; flex: 0 0 auto; }
  .inv-story-qr svg { width: 100%; height: 100%; display: block; }
  .inv-story-text { flex: 0 1 auto; min-width: 0; }
  .inv-p2-short { position: absolute; left: 0; right: 0; bottom: -18px; font-size: 11px; color: #b00020; text-align: center; }
  /* Options above each invoice, on screen only. */
  .inv-opts { width: 4in; margin: 26px auto -12px; padding: 8px 10px; border: 1px solid #d8cfb8; border-radius: 6px; background: #faf7f0; font-size: 12px; }
  .inv-opts-row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; }
  .inv-opts select, .inv-opts input[type="search"], .inv-opts textarea, .inv-toolbar select { border: 1px solid #bbb; border-radius: 4px; background: #fff; padding: 2px 4px; font-size: 12px; }
  .inv-opts textarea { display: block; width: 100%; margin-top: 6px; padding: 5px 7px; }
  .inv-opts button { padding: 2px 9px; border: 1px solid #b8860b; border-radius: 5px; background: #fff3c4; font-weight: 600; cursor: pointer; }
  .inv-opts-where { margin: 5px 0 0; color: #666; font-size: 11px; }
  .inv-opts-warn { color: #b00020; }
  .inv-opts-look { color: #7a4b00; }
  .inv-pick { margin-top: 8px; border-top: 1px solid #d8cfb8; padding-top: 8px; }
  .inv-pick form { display: flex; gap: 6px; }
  .inv-pick input[type="search"] { flex: 1; min-width: 0; }
  .inv-pick-list { max-height: 330px; overflow-y: auto; margin-top: 6px; }
  .inv-pick-item { display: flex; align-items: center; gap: 8px; padding: 4px 0; border-bottom: 1px solid #e8e0cc; cursor: pointer; }
  .inv-pick-item img { width: 44px; height: 44px; object-fit: cover; flex: 0 0 auto; }
  .inv-pick-item span { flex: 1; min-width: 0; }
  /* "Make it all fit" (.inv-room, --k = ROOM_STEPS): tighter spacing and
     smaller pictures at every step, then smaller type for the order. Type
     that is already tiny (ship-to, web addresses) keeps its size. */
  .inv-room .inv-brands { padding-bottom: 4px; }
  .inv-room .inv-logo { width: 0.4in; height: 0.4in; }
  .inv-room .inv-logo-tes { width: 0.65in; height: 0.42in; }
  .inv-room .inv-brands.inv-brands-three .inv-logo,
  .inv-room .inv-brands.inv-brands-three .inv-logo-tes { width: 0.55in; height: 0.3in; }
  .inv-room .inv-saleline { margin-top: 4px; font-size: calc(11px * var(--k)); }
  .inv-room .inv-note { font-size: max(8px, calc(10px * var(--k))); }
  .inv-room .inv-al { margin-top: 4px; padding: 2px 6px; border-width: 2px; }
  .inv-room .inv-al-head { font-size: calc(14px * var(--k)); }
  .inv-room .inv-al-sub { font-size: calc(11px * var(--k)); }
  .inv-room .inv-lines { margin-top: 2px; }
  .inv-room .inv-line { padding: 3px 0; }
  .inv-room .inv-thumb { width: calc(0.38in * var(--k)); height: calc(0.38in * var(--k)); }
  .inv-room .inv-title { font-size: calc(12px * var(--k)); line-height: 1.2; }
  .inv-room .inv-qty { margin-top: 1px; font-size: calc(11px * var(--k)); }
  .inv-room .inv-sku, .inv-room .inv-line-price { font-size: calc(12px * var(--k)); }
  .inv-room .inv-line-price, .inv-room .inv-price { padding: 0 2px; }
  .inv-room .inv-price { font-size: calc(18px * var(--k)); }
  .inv-room .inv-total { margin-top: 3px; padding-top: 3px; }
  .inv-room .inv-footer { margin-top: 5px; }
  /* The coupon keeps its type and QR size; only the air around it goes. */
  .inv-room ~ .inv-coupon { margin-top: 6px; padding-top: 4px; padding-bottom: 4px; }
  .inv-room ~ .inv-webuy { margin-top: 4px; }
  .inv-room-ctl { margin: 8px 0 0; font-size: 11px; color: #444; text-align: center; }
  .inv-room-ctl button { padding: 3px 10px; border: 1px solid #b8860b; border-radius: 5px; background: #fff3c4; color: #000; font-size: 11px; font-weight: 600; cursor: pointer; }
  .inv-next-label { margin-top: 14px; border-top: 2px dashed #b8860b; font-size: 11px; color: #7a4b00; text-align: center; }
  /* The marketplace second label (SecondPage). Black on white, thick borders, no
     solid fills: a filled black area smears on the Zebra. */
  .inv-p2 { display: flex; flex-direction: column; gap: 0.12in; }
  .inv-p2 p { margin: 0; }
  .inv-p2-thanks { font-size: 15px; font-weight: 800; text-align: center; overflow-wrap: anywhere; }
  .inv-p2-save { padding: 8px 8px 9px; border: 3px solid #000; border-radius: 6px; text-align: center; break-inside: avoid; }
  .inv-p2-save-head { font-family: Arial, Helvetica, sans-serif; font-size: 18px; font-weight: 900; line-height: 1.15; text-transform: uppercase; letter-spacing: .02em; }
  .inv-p2-save-row { display: flex; align-items: center; gap: 10px; margin-top: 6px; text-align: left; }
  .inv-p2-save-text { flex: 1; min-width: 0; }
  .inv-p2-save-how { font-size: 12.5px; line-height: 1.3; }
  .inv-p2-heart { font-size: 20px; font-weight: 900; line-height: 0; vertical-align: -2px; }
  .inv-p2-save-why { margin-top: 4px !important; font-size: 11px; line-height: 1.3; }
  .inv-p2-qr { width: 0.95in; height: 0.95in; flex: 0 0 auto; }
  .inv-p2-qr svg { width: 100%; height: 100%; display: block; }
  .inv-p2-more { break-inside: avoid; }
  .inv-p2-more-head { padding-bottom: 3px; border-bottom: 1px solid #000; font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: .08em; }
  .inv-p2-item { display: flex; align-items: center; gap: 8px; padding: 5px 0; border-bottom: 1px solid #000; }
  .inv-p2-item-title { flex: 1; min-width: 0; font-size: 11.5px; font-weight: 600; line-height: 1.25; overflow-wrap: anywhere;
    display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .inv-p2-item-price { flex: 0 0 auto; font-size: 12px; font-weight: 700; white-space: nowrap; }
  .inv-p2-where { font-size: 11px; line-height: 1.35; text-align: center; break-inside: avoid; }
  .inv-p2-webuy { margin-top: auto !important; padding-top: 6px; border-top: 1px solid #000; font-size: 12.5px; line-height: 1.3; text-align: center; break-inside: avoid; }
  .inv-p2-webuy b { font-size: 13.5px; font-weight: 900; }
  /* Squeezed (SecondPage measures and adds this when the label runs long). */
  .inv-p2-tight { gap: 0.07in; }
  .inv-p2-tight .inv-p2-save { padding: 5px 8px 6px; }
  .inv-p2-tight .inv-p2-save-row { margin-top: 4px; }
  .inv-p2-tight .inv-p2-qr { width: 0.8in; height: 0.8in; }
  .inv-p2-tight .inv-p2-item { padding: 3px 0; }
  .inv-p2-tight .inv-thumb { width: 0.38in; height: 0.38in; }
  .inv-p2-tight .inv-p2-where { font-size: 10.5px; line-height: 1.3; }
  .inv-p2-tight .inv-p2-webuy { padding-top: 4px; }
  @page { size: 4in 6in; margin: 0.15in; }
  @media print {
    html, body { margin: 0 !important; padding: 0 !important; background: #fff !important; min-height: 0 !important; display: block !important; }
    body header, body footer, body nav, .no-print { display: none !important; }
    .inv-page { padding: 0; background: #fff; }
    .invoice { width: auto; min-height: 0; margin: 0; padding: 0; box-shadow: none; break-after: page; }
    .invoice:last-child { break-after: auto; }
    .inv-brands, .inv-saleline, .inv-shipto, .inv-line, .inv-total, .inv-footer { break-inside: avoid; }
    .inv-brands, .inv-saleline { break-after: avoid; }
    .inv-total, .inv-footer { break-before: avoid; }
    .inv-next-label { height: 0; margin: 0; border: 0; break-before: page; }
    .inv-next-label + * { break-before: auto; margin-top: 0; }
    .inv-price, .inv-line-price { border-color: transparent !important; color: #000 !important; }
    .inv-coupon-skip, .inv-stock-skip, .inv-footer-skip { display: none !important; }
  }
`;
