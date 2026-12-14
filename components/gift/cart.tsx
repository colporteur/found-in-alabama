"use client";

// GIFT-1: the gift certificate parts of the cart, shared by the two cart
// views (Found in Alabama's, which Revelry & Reverence reuses, and The
// Ephemeral State's). useGiftCart keeps a server-priced total whenever the
// cart buys or spends a certificate or carries a typed coupon code; the
// three small components draw the lines, the code box and the totals.

import { useEffect, useRef, useState } from "react";
import { useCart } from "@/components/tes/CartProvider";

export type GiftTone = "fia" | "tes";
const TONE: Record<GiftTone, { card: string; soft: string; muted: string; price: string; input: string; button: string; rule: string }> = {
  fia: {
    card: "flex gap-4 bg-white rounded-lg ring-1 ring-brand-ink/10 p-3",
    soft: "bg-brand-paper",
    muted: "text-brand-ink/55",
    price: "font-marker text-lg whitespace-nowrap",
    input: "flex-1 min-w-0 border border-brand-ink/25 rounded-md px-2 py-1.5 text-sm bg-white uppercase placeholder:normal-case",
    button: "px-3 py-1.5 rounded-md border border-brand-ink/30 text-sm hover:bg-brand-paper disabled:opacity-50",
    rule: "border-brand-ink/10",
  },
  tes: {
    card: "flex gap-4 bg-white rounded-lg ring-1 ring-tes-ink/10 p-3",
    soft: "bg-tes-cream",
    muted: "text-tes-ink/55",
    price: "font-typewriter text-lg whitespace-nowrap",
    input: "flex-1 min-w-0 border border-tes-ink/25 rounded-md px-2 py-1.5 text-sm bg-white uppercase placeholder:normal-case",
    button: "px-3 py-1.5 rounded-md border border-tes-ink/30 text-sm hover:bg-tes-cream disabled:opacity-50",
    rule: "border-tes-ink/10",
  },
};

const fmt = (cents: number) => `$${(cents / 100).toFixed(2)}`;

export type GiftPricing = {
  merchandiseCents: number;
  shippingCents: number;
  shippingFree: boolean;
  shipLabel: string | null;
  giftPurchaseCents: number;
  coupon: { code: string; percent: number; offCents: number } | null;
  cards: { code: string; masked: string; balanceCents: number; useCents: number }[];
  giftAppliedCents: number;
  chargeCents: number;
};

type QuoteReply = Partial<GiftPricing> & { ok?: boolean; error?: string; unavailable?: string[]; badGiftCodes?: string[]; badCoupon?: boolean };

export function useGiftCart(site: "fia" | "tes" | "rnr") {
  const cart = useCart();
  const { lines, gifts, giftCodes, couponCode, ready } = cart;
  const active = gifts.length > 0 || giftCodes.length > 0 || !!couponCode;
  const [pricing, setPricing] = useState<GiftPricing | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const seq = useRef(0);

  /** What the checkout and quote requests add to { lines }. */
  const extras = {
    gifts: gifts.map((g) => ({ ...g, recipientEmailAgain: g.recipientEmail })),
    giftCodes,
    couponCode: couponCode ?? undefined,
  };

  /** A reply that names a bad code or a sold item: drop it from the cart. */
  function absorb(json: { unavailable?: string[]; badGiftCodes?: string[]; badCoupon?: boolean }) {
    for (const id of json.unavailable ?? []) cart.remove(id);
    for (const c of json.badGiftCodes ?? []) cart.removeGiftCode(c);
    if (json.badCoupon) cart.setCouponCode(null);
  }

  const key = JSON.stringify([lines.map((l) => [l.itemId, l.quantity]), gifts, giftCodes, couponCode]);
  useEffect(() => {
    if (!ready) return;
    if (!active) {
      setPricing(null);
      setError(null);
      return;
    }
    const mine = ++seq.current;
    setLoading(true);
    const t = setTimeout(async () => {
      try {
        const res = await fetch("/api/gift/quote", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ site, lines: lines.map((l) => ({ itemId: l.itemId, quantity: l.quantity })), ...extras }),
        });
        const json = (await res.json()) as QuoteReply;
        if (mine !== seq.current) return;
        if (res.ok && json.ok) {
          setPricing(json as GiftPricing);
          setError(null);
        } else {
          setPricing(null);
          setError(json.error ?? "Couldn't price this cart.");
          absorb(json);
        }
      } catch {
        if (mine === seq.current) {
          setPricing(null);
          setError("Couldn't price this cart — try again.");
        }
      } finally {
        if (mine === seq.current) setLoading(false);
      }
    }, 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, ready, active, site]);

  /** The code box: works out what the code is and adds it to the cart. */
  async function applyCode(typed: string): Promise<string | null> {
    try {
      const res = await fetch("/api/gift/code", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code: typed }) });
      const json = (await res.json()) as { ok?: boolean; kind?: "gift" | "coupon"; code?: string; error?: string };
      if (!res.ok || !json.ok || !json.code) return json.error ?? "That code can't be used.";
      if (json.kind === "gift") cart.addGiftCode(json.code);
      else cart.setCouponCode(json.code);
      return null;
    } catch {
      return "Couldn't check that code — try again.";
    }
  }

  return { active, pricing, error, loading, extras, absorb, applyCode, gifts, giftCodes, couponCode, removeGift: cart.removeGift, removeGiftCode: cart.removeGiftCode, setCouponCode: cart.setCouponCode };
}

export type GiftCartState = ReturnType<typeof useGiftCart>;

/** The certificates being bought, as cart lines (inside the cart's <ul>). */
export function GiftCartLines({ g, tone }: { g: GiftCartState; tone: GiftTone }) {
  const t = TONE[tone];
  return (
    <>
      {g.gifts.map((x) => (
        <li key={x.id} className={t.card}>
          <div className={`w-20 h-20 rounded ${t.soft} flex items-center justify-center text-3xl`} aria-hidden>
            🎁
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium leading-tight">Gift certificate for {x.recipientName}</p>
            <p className={`text-xs ${t.muted} mt-1`}>
              {x.delivery === "mail"
                ? `Printed and mailed to ${x.mailTo?.city ?? ""}, ${x.mailTo?.state ?? ""}`
                : x.sendOn
                ? `Emailed to ${x.recipientEmail} on ${x.sendOn}`
                : `Emailed to ${x.recipientEmail} within minutes of payment`}
            </p>
            <button type="button" onClick={() => g.removeGift(x.id)} className={`text-xs ${t.muted} hover:text-red-700 underline underline-offset-2 mt-2`}>
              Remove
            </button>
          </div>
          <p className={t.price}>{fmt(Math.round(x.amount * 100))}</p>
        </li>
      ))}
    </>
  );
}

/** "Have a gift certificate or coupon code?" with what is already applied. */
export function GiftCodeBox({ g, tone }: { g: GiftCartState; tone: GiftTone }) {
  const t = TONE[tone];
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const masked = (code: string) => g.pricing?.cards.find((c) => c.code === code)?.masked ?? `GIFT-••••-••••-${code.slice(-4)}`;

  async function apply() {
    if (!typed.trim()) return;
    setBusy(true);
    setProblem(null);
    const err = await g.applyCode(typed);
    setBusy(false);
    if (err) setProblem(err);
    else setTyped("");
  }

  return (
    <div className={`border-t ${t.rule} pt-3 space-y-2`}>
      <label htmlFor="cart-code" className="block text-xs font-medium">
        Gift certificate or coupon code
      </label>
      <div className="flex gap-2">
        <input
          id="cart-code"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void apply();
            }
          }}
          placeholder="GIFT-XXXX-XXXX-XXXX"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          className={t.input}
        />
        <button type="button" onClick={() => void apply()} disabled={busy || !typed.trim()} className={t.button}>
          {busy ? "Checking…" : "Apply"}
        </button>
      </div>
      {problem && <p className="text-xs bg-red-50 text-red-800 rounded px-3 py-2">{problem}</p>}
      {(g.giftCodes.length > 0 || g.couponCode) && (
        <ul className="text-xs space-y-1">
          {g.giftCodes.map((c) => (
            <li key={c} className="flex justify-between gap-2">
              <span className="font-mono">{masked(c)}</span>
              <button type="button" onClick={() => g.removeGiftCode(c)} className={`${t.muted} hover:text-red-700 underline underline-offset-2`}>
                Remove
              </button>
            </li>
          ))}
          {g.couponCode && (
            <li className="flex justify-between gap-2">
              <span className="font-mono">{g.couponCode}</span>
              <button type="button" onClick={() => g.setCouponCode(null)} className={`${t.muted} hover:text-red-700 underline underline-offset-2`}>
                Remove
              </button>
            </li>
          )}
        </ul>
      )}
    </div>
  );
}

/** The totals for a cart on the gift road, all from the server. */
export function GiftSummary({ g, tone }: { g: GiftCartState; tone: GiftTone }) {
  const t = TONE[tone];
  const p = g.pricing;
  if (!p) return <p className={`text-sm ${t.muted}`}>{g.loading ? "Calculating…" : g.error ?? ""}</p>;
  const hasItems = p.merchandiseCents > 0;
  return (
    <>
      {hasItems && (
        <div className="flex justify-between text-sm">
          <span>Subtotal</span>
          <span className="tabular-nums">{fmt(p.merchandiseCents)}</span>
        </div>
      )}
      {p.coupon && (
        <div className="flex justify-between text-sm text-green-800">
          <span>
            {p.coupon.percent}% off
            <span className={`block text-xs ${t.muted}`}>Code {p.coupon.code} · items only</span>
          </span>
          <span className="tabular-nums">−{fmt(p.coupon.offCents)}</span>
        </div>
      )}
      {hasItems && (
        <div className="flex justify-between text-sm">
          <span>
            Shipping
            {p.shipLabel && !p.shippingFree && <span className={`block text-xs ${t.muted}`}>{p.shipLabel}</span>}
          </span>
          <span className="tabular-nums">{p.shippingFree ? <span className="text-green-700 font-medium">Free</span> : fmt(p.shippingCents)}</span>
        </div>
      )}
      {p.giftPurchaseCents > 0 && (
        <div className="flex justify-between text-sm">
          <span>Gift certificate{g.gifts.length === 1 ? "" : "s"}</span>
          <span className="tabular-nums">{fmt(p.giftPurchaseCents)}</span>
        </div>
      )}
      {p.cards.map((c) => (
        <div key={c.code} className="flex justify-between text-sm text-green-800">
          <span>
            Paid by gift certificate
            <span className={`block text-xs ${t.muted}`}>
              {c.masked} · {fmt(c.balanceCents - c.useCents)} stays on it
            </span>
          </span>
          <span className="tabular-nums">−{fmt(c.useCents)}</span>
        </div>
      ))}
      {p.cards.length > 0 && p.giftAppliedCents === 0 && p.giftPurchaseCents > 0 && (
        <p className={`text-xs ${t.muted}`}>A gift certificate can&rsquo;t pay for another gift certificate.</p>
      )}
      <div className={`border-t ${t.rule} pt-3 flex justify-between font-medium`}>
        <span>{p.giftAppliedCents > 0 ? "Left to pay" : "Total"}</span>
        <span className={`${t.price} tabular-nums`}>{fmt(p.chargeCents)}</span>
      </div>
      {g.error && <p className="text-xs bg-amber-50 text-amber-900 rounded px-3 py-2">{g.error}</p>}
    </>
  );
}
