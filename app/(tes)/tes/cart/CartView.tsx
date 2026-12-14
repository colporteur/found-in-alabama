"use client";

import { useState } from "react";
import Link from "next/link";
import { useCart } from "@/components/tes/CartProvider";
import { GiftCartLines, GiftCodeBox, GiftSummary, useGiftCart } from "@/components/gift/cart";
import {
  quoteShipping,
  SHIP_SCHEDULE,
  type CartShipInput,
} from "@/lib/tes/shipping";

const fmt = (n: number) => `$${n.toFixed(2)}`;

export default function CartView({
  home,
  giftOn = false,
  giftHref = "/gift-cards",
}: {
  home: string;
  /** GIFT-1: whether gift certificates are switched on for this visitor. */
  giftOn?: boolean;
  giftHref?: string;
}) {
  const { lines, remove, setQuantity, ready } = useCart();
  const [checkingOut, setCheckingOut] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  // GIFT-1: when the cart buys or spends a gift certificate (or has a
  // typed coupon code), the totals and the checkout come from the gift
  // road; otherwise everything below works as it always has.
  const gift = useGiftCart("tes");

  async function startCheckout() {
    setCheckingOut(true);
    setCheckoutError(null);
    try {
      const res = await fetch("/api/tes/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lines: lines.map((l) => ({ itemId: l.itemId, quantity: l.quantity })),
          ...(gift.active ? gift.extras : {}),
        }),
      });
      const json = (await res.json()) as {
        url?: string;
        error?: string;
        unavailable?: string[];
        badGiftCodes?: string[];
        badCoupon?: boolean;
      };
      if (res.ok && json.url) {
        window.location.href = json.url;
        return;
      }
      if (json.unavailable?.length) {
        for (const id of json.unavailable) remove(id);
      }
      gift.absorb(json);
      setCheckoutError(json.error ?? "Checkout failed — please try again.");
    } catch {
      setCheckoutError("Checkout failed — please try again.");
    } finally {
      setCheckingOut(false);
    }
  }

  const quote = quoteShipping(
    lines.map(
      (l): CartShipInput => ({
        shipClass: l.shipClass,
        quantity: l.quantity,
        price: l.price,
      })
    )
  );

  return (
    <section className="container-content py-12">
      <Link href={home} className="text-sm text-tes-ink/60 hover:text-tes-ink">
        ← Keep browsing
      </Link>
      <h1 className="font-typewriter text-3xl md:text-5xl leading-tight mt-3 mb-8">
        Your cart
      </h1>

      {!ready ? null : lines.length === 0 && gift.gifts.length === 0 ? (
        <div className="bg-white rounded-xl ring-1 ring-tes-ink/10 p-12 text-center">
          <p className="font-typewriter text-2xl text-tes-ink/40 mb-1">
            Nothing here yet.
          </p>
          <p className="text-sm text-tes-ink/60">
            Add a few paper survivors and they&rsquo;ll wait for you here.
          </p>
          {giftOn && (
            <p className="text-sm text-tes-ink/60 mt-3">
              Shopping for someone else?{" "}
              <Link href={giftHref} className="underline underline-offset-2">
                Send a gift certificate
              </Link>
              , delivered by email within minutes.
            </p>
          )}
        </div>
      ) : (
        <div className="grid gap-8 lg:grid-cols-[1fr_320px] items-start">
          <ul className="space-y-3">
            {lines.map((l) => (
              <li
                key={l.itemId}
                className="flex gap-4 bg-white rounded-lg ring-1 ring-tes-ink/10 p-3"
              >
                {l.imageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={l.imageUrl}
                    alt=""
                    className="w-20 h-20 object-cover rounded"
                  />
                ) : (
                  <div className="w-20 h-20 rounded bg-tes-cream" />
                )}
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium leading-tight line-clamp-2">
                    {l.title}
                  </p>
                  <p className="text-xs text-tes-ink/50 mt-1">
                    {SHIP_SCHEDULE[l.shipClass].label}
                  </p>
                  <div className="flex items-center gap-3 mt-2">
                    <div className="inline-flex items-center rounded border border-tes-ink/15">
                      <button
                        type="button"
                        onClick={() => setQuantity(l.itemId, l.quantity - 1)}
                        className="px-2 py-0.5 text-sm hover:bg-tes-cream"
                        aria-label="Decrease quantity"
                      >
                        −
                      </button>
                      <span className="px-2 text-sm tabular-nums">
                        {l.quantity}
                      </span>
                      <button
                        type="button"
                        onClick={() => setQuantity(l.itemId, l.quantity + 1)}
                        className="px-2 py-0.5 text-sm hover:bg-tes-cream"
                        aria-label="Increase quantity"
                      >
                        +
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => remove(l.itemId)}
                      className="text-xs text-tes-ink/50 hover:text-red-700 underline underline-offset-2"
                    >
                      Remove
                    </button>
                  </div>
                </div>
                <p className="font-typewriter text-lg whitespace-nowrap">
                  {fmt(l.price * l.quantity)}
                </p>
              </li>
            ))}
            <GiftCartLines g={gift} tone="tes" />
          </ul>

          <aside className="bg-white rounded-xl ring-1 ring-tes-ink/10 p-5 space-y-3 lg:sticky lg:top-6">
            {gift.active ? (
              <GiftSummary g={gift} tone="tes" />
            ) : (
              <>
                <div className="flex justify-between text-sm">
                  <span>Subtotal</span>
                  <span className="tabular-nums">{fmt(quote.subtotal)}</span>
                </div>
                <div className="flex justify-between text-sm">
                  <span>Shipping</span>
                  <span className="tabular-nums">
                    {quote.free ? (
                      <span className="text-green-700 font-medium">Free</span>
                    ) : (
                      fmt(quote.shipping)
                    )}
                  </span>
                </div>
                {!quote.free && quote.remainingForFree > 0 && (
                  <p className="text-xs bg-tes-kraft/15 text-tes-ink rounded px-3 py-2">
                    Add {fmt(quote.remainingForFree)} more and shipping is free.
                  </p>
                )}
                <div className="border-t border-tes-ink/10 pt-3 flex justify-between font-medium">
                  <span>Total</span>
                  <span className="font-typewriter text-xl tabular-nums">
                    {fmt(quote.subtotal + quote.shipping)}
                  </span>
                </div>
              </>
            )}
            {giftOn && <GiftCodeBox g={gift} tone="tes" />}
            {checkoutError && (
              <p className="text-xs bg-red-50 text-red-800 rounded px-3 py-2">
                {checkoutError}
              </p>
            )}
            <button
              type="button"
              onClick={startCheckout}
              disabled={checkingOut || (gift.active ? gift.loading || !gift.pricing : lines.length === 0)}
              className="w-full px-4 py-3 rounded-md bg-tes-ink text-tes-cream font-medium hover:bg-tes-ink/85 transition-colors disabled:opacity-50"
            >
              {checkingOut ? "Preparing checkout…" : "Checkout"}
            </button>
            <p className="text-[11px] text-tes-ink/45 leading-snug">
              Secure payment by Stripe. We re-verify availability at
              checkout — cross-listed inventory occasionally sells elsewhere
              first.
            </p>
          </aside>
        </div>
      )}
    </section>
  );
}
