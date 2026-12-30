// /admin/ship — the to-ship queue (Phase 4a). Every sale on every venue
// since the start date, one row per package, from pick → packed → shipped.
// Replaces the Nifty Pick List's "Include up to here"; Nifty is not read.

import GiftToMail from "@/app/(fia)/admin/gift-cards/ToMail";
import Link from "next/link";
import {
  SHIP_TABS,
  fulfillmentSettings,
  loadShipQueue,
  shipTablesReady,
  syncShipQueue,
  type ShipTab,
} from "@/lib/fulfillment/queue";
import { ShipTable, StartForm, SyncButton } from "./ShipControls";
import { FULFILLMENT_SCOPE, hasGrantedScope } from "@/lib/ebay/oauth";
import { shelfChoices } from "@/lib/shop/invoice-pitch";
import { searchChoices } from "@/lib/shop/invoice-search-server";
import { couponSettings } from "@/lib/shop/coupons";
import { alabamaOrderIds } from "@/lib/shop/alabama";
import { webOrderExtras, type WebOrderExtra } from "@/lib/fulfillment/web-orders";
import { pickTally, type PickTally } from "@/lib/fulfillment/tally";
import { loadRefundHints } from "@/lib/fulfillment/refunds";
import { booksSettings } from "@/lib/books/books";
import { DEFAULT_BOOKS_SETTINGS } from "@/lib/books/fees";

export const dynamic = "force-dynamic";

const TAB_LABEL: Record<ShipTab, string> = {
  to_pick: "To pick",
  packed: "Packed",
  shipped: "Shipped (30 days)",
  cancelled: "Cancelled (30 days)",
};

const VENUE_LABEL: Record<string, string> = {
  ebay: "eBay",
  mercari: "Mercari",
  poshmark: "Poshmark",
  depop: "Depop",
  whatnot: "Whatnot",
  hip: "Hip",
  tes: "TES",
  fia: "FIA",
  rnr: "R&R",
};
const usd = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** What the packages shown under "To pick" come to: item prices less the
 *  marketplace's cut. A ballpark; the books have the full picture. */
function TallyStrip({ t }: { t: PickTally }) {
  const cell = "px-4 py-3";
  const label = "text-xs uppercase tracking-wider text-brand-ink/50";
  const notes = [
    "Item prices only; shipping and sales tax are left out.",
    t.estimated > 0
      ? `The cut is estimated from your fee rates on ${t.estimated} of ${t.packages} package${t.packages === 1 ? "" : "s"}.`
      : "The cut is each marketplace's real fee.",
    t.unpriced > 0 ? `${t.unpriced} item${t.unpriced === 1 ? " has" : "s have"} no price on record and count as $0.` : null,
    "Item cost and postage aren't taken off.",
  ].filter(Boolean);
  return (
    <div className="mb-6 rounded border border-brand-ink/15 bg-brand-ink/[0.03]">
      <div className="flex flex-wrap items-stretch divide-x divide-brand-ink/10">
        <div className={cell}>
          <div className={label}>To pick</div>
          <div className="text-lg">
            {t.packages} package{t.packages === 1 ? "" : "s"} · {t.items} item{t.items === 1 ? "" : "s"}
          </div>
        </div>
        <div className={cell}>
          <div className={label}>Sales</div>
          <div className="text-lg tabular-nums">{usd(t.sales)}</div>
        </div>
        <div className={cell}>
          <div className={label}>Marketplace cut</div>
          <div className="text-lg tabular-nums">−{usd(t.fees)}</div>
        </div>
        <div className={cell}>
          <div className={label}>You keep, about</div>
          <div className="text-lg font-semibold tabular-nums">{usd(t.net)}</div>
        </div>
      </div>
      {t.byVenue.length > 1 && (
        <p className="px-4 py-2 border-t border-brand-ink/10 text-sm text-brand-ink/70">
          {t.byVenue.map((v, i) => (
            <span key={v.venue} className="whitespace-nowrap">
              {i > 0 && <span className="mx-2 text-brand-ink/30">·</span>}
              {VENUE_LABEL[v.venue] ?? v.venue} {usd(v.net)}
              <span className="text-brand-ink/50"> ({v.packages})</span>
            </span>
          ))}
        </p>
      )}
      <p className="px-4 py-2 border-t border-brand-ink/10 text-xs text-brand-ink/50">
        {notes.join(" ")}{" "}
        <Link href="/admin/books/settings" className="underline hover:text-brand-ink">
          Fee rates
        </Link>
      </p>
    </div>
  );
}

export default async function ShipPage({ searchParams }: { searchParams: { tab?: string } }) {
  if (!(await shipTablesReady())) {
    return (
      <section className="container-content py-12 max-w-3xl">
        <h1 className="font-marker text-4xl mb-4">To ship</h1>
        <p className="text-brand-ink/80">
          The shipping tables don&apos;t exist yet. Run the migration (<code>npm run db:migrate</code>).
        </p>
      </section>
    );
  }

  const settings = await fulfillmentSettings();
  if (!settings.startDate) {
    return (
      <section className="container-content py-12 max-w-3xl">
        <p className="text-xs uppercase tracking-wider text-brand-earth mb-3">Fulfillment</p>
        <h1 className="font-marker text-4xl mb-4">To ship</h1>
        <p className="text-brand-ink/80 mb-6">
          Pick the first day of sales this queue should cover. Sales before it never show up here, so pick a
          day you haven&apos;t packed yet through Nifty.
        </p>
        <StartForm />
      </section>
    );
  }

  const sync = await syncShipQueue().catch((err) => {
    console.error("[ship] sync failed", err);
    return null;
  });
  const ebayAccess = await hasGrantedScope(FULFILLMENT_SCOPE).catch(() => false);
  const tab: ShipTab = SHIP_TABS.includes(searchParams.tab as ShipTab) ? (searchParams.tab as ShipTab) : "to_pick";
  const { orders, counts } = await loadShipQueue(tab);
  // A ballpark of what's waiting to be picked: item prices less the venue's cut.
  const tally =
    tab === "to_pick" && orders.length
      ? pickTally(orders, await booksSettings().catch(() => DEFAULT_BOOKS_SETTINGS))
      : null;
  // Website / Hip packages: the delist toggle and the Pirate Ship handoff.
  const web: Record<string, WebOrderExtra[]> = await webOrderExtras(
    orders.filter((o) => o.venue === "tes" || o.venue === "fia" || o.venue === "hip").map((o) => o.id)
  ).catch((err) => (console.error("[ship] website order extras failed", err), {}));
  // COUPON-3: packages going to Alabama (sticker chip; FIA code by default).
  const alabama =
    tab === "to_pick" || tab === "packed"
      ? await alabamaOrderIds(orders.map((o) => o.id)).catch((err) => (console.error("[ship] alabama check failed", err), new Set<string>()))
      : new Set<string>();
  // Several orders from one buyer in one package: offer the shipping refund.
  const refunds =
    tab === "cancelled"
      ? {}
      : await loadRefundHints(orders.map((o) => o.id)).catch((err) => (console.error("[ship] refund hints failed", err), {}));
  // COUPON-2b: the invoice stock line's shelf per package (automatic, or picked).
  const coupon = await couponSettings().catch(() => null);
  const shelves =
    tab === "to_pick" && coupon?.enabled !== false && coupon?.stockLine !== false
      ? await shelfChoices(orders, coupon?.stockMin ?? 25, alabama).catch((err) => (console.error("[ship] shelf choices failed", err), null))
      : null;
  // COUPON-2c: suggested place searches, recent searches, and each package's own.
  const searches = shelves
    ? await searchChoices(
        orders.map((o) => ({
          id: o.id,
          titles: o.lines.map((l) => l.title ?? ""),
          // Saved searches run on the two older stores' search; a package
          // pitched to Revelry & Reverence is offered Found in Alabama searches.
          site: shelves.perOrder[o.id]?.site === "tes" || (!shelves.perOrder[o.id] && o.venue === "tes") ? "tes" : "fia",
          pitchSearch: o.pitchSearch,
        }))
      ).catch((err) => (console.error("[ship] search choices failed", err), null))
    : null;

  return (
    <section className="container-content py-12">
      <p className="text-xs uppercase tracking-wider text-brand-earth mb-3">Fulfillment</p>
      <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
        <div>
          <h1 className="font-marker text-4xl md:text-5xl">To ship</h1>
          <p className="text-sm text-brand-ink/60 mt-2">
            Every venue&apos;s sales since {settings.startDate}, from sale detection. Website and Hip orders mark
            themselves shipped from the TES orders page; mark the rest here.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Link href="/admin/ship/coupons" className="text-sm underline text-brand-ink/70 hover:text-brand-ink">
            Invoice coupons
          </Link>
          <Link href="/admin/ship/refund" className="text-sm underline text-brand-ink/70 hover:text-brand-ink">
            Shipping refunds
          </Link>
          <Link href="/admin/gift-cards" className="text-sm underline text-brand-ink/70 hover:text-brand-ink">
            Gift certificates
          </Link>
          <SyncButton />
        </div>
      </div>

      <GiftToMail />

      {!ebayAccess && (
        <div className="mb-6 rounded border border-amber-300 bg-amber-50 p-4 text-sm">
          <strong>Connect eBay order access</strong> so eBay packages show the buyer and ship-to, group eBay&apos;s
          combined orders, and mark themselves shipped. It&apos;s read-only. Open{" "}
          <Link href="/admin/ebay/sales/connect" className="underline">eBay connection</Link> and click Connect
          (or Reconnect), then approve on eBay.
        </div>
      )}
      {sync?.ebayError && (
        <div className="mb-6 rounded border border-red-300 bg-red-50 p-3 text-sm">
          Couldn&apos;t read eBay orders: {sync.ebayError}
        </div>
      )}

      <div className="flex flex-wrap gap-2 text-sm mb-6">
        {SHIP_TABS.map((t) => (
          <Link
            key={t}
            href={t === "to_pick" ? "/admin/ship" : `/admin/ship?tab=${t}`}
            className={`px-3 py-1 rounded-full border ${
              t === tab ? "bg-brand-ink text-white border-brand-ink" : "border-brand-ink/20 hover:border-brand-ink/50"
            }`}
          >
            {TAB_LABEL[t]} ({counts[t] ?? 0})
          </Link>
        ))}
      </div>

      {tally && <TallyStrip t={tally} />}

      <ShipTable
        orders={orders}
        tab={tab}
        startDate={settings.startDate}
        shelves={shelves}
        searches={searches}
        alabama={Array.from(alabama)}
        web={web}
        refunds={refunds}
      />
    </section>
  );
}
