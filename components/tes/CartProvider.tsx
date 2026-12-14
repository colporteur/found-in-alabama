"use client";

// Storefront cart (The Ephemeral State, and since Phase FIA-SHOP-1 also
// foundinalabama.com with its own storage key) — client-side React
// context persisted to localStorage. Prices/classes stored here are for DISPLAY; checkout
// (phase 2b) re-verifies every line against the mirror and live eBay
// server-side, so a tampered localStorage can't change what's charged.

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import type { ShipClass } from "@/lib/tes/shipping";

export type CartLine = {
  itemId: string;
  title: string;
  price: number;
  imageUrl: string | null;
  shipClass: ShipClass;
  quantity: number;
};

/** GIFT-1: a gift certificate waiting in the cart (the purchase form's
 *  fields; the server checks every one again at checkout). */
export type GiftCartLine = {
  id: string;
  amount: number;
  delivery: "email" | "mail";
  recipientName: string;
  recipientEmail: string | null;
  fromName: string;
  message: string | null;
  sendOn: string | null;
  mailTo: { name: string; line1: string; line2: string | null; city: string; state: string; zip: string } | null;
};

type GiftState = { gifts: GiftCartLine[]; giftCodes: string[]; couponCode: string | null };
const NO_GIFT: GiftState = { gifts: [], giftCodes: [], couponCode: null };

type CartContextValue = {
  lines: CartLine[];
  /** GIFT-1: certificates being bought, certificate codes to pay with, and
   *  a coupon code typed in the cart. */
  gifts: GiftCartLine[];
  giftCodes: string[];
  couponCode: string | null;
  addGift: (g: Omit<GiftCartLine, "id">) => void;
  removeGift: (id: string) => void;
  addGiftCode: (code: string) => void;
  removeGiftCode: (code: string) => void;
  setCouponCode: (code: string | null) => void;
  count: number;
  add: (line: Omit<CartLine, "quantity">) => void;
  remove: (itemId: string) => void;
  setQuantity: (itemId: string, quantity: number) => void;
  clear: () => void;
  /** True once localStorage has been read (avoids hydration flicker). */
  ready: boolean;
};

const CartContext = createContext<CartContextValue | null>(null);
const STORAGE_KEY = "tes_cart_v1";

export function CartProvider({
  children,
  storageKey = STORAGE_KEY,
}: {
  children: React.ReactNode;
  /** localStorage key — FIA passes its own (Phase FIA-SHOP-1). */
  storageKey?: string;
}) {
  const [lines, setLines] = useState<CartLine[]>([]);
  const [gift, setGift] = useState<GiftState>(NO_GIFT);
  const [ready, setReady] = useState(false);
  const giftKey = `${storageKey}_gift`;

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as CartLine[];
        if (Array.isArray(parsed)) setLines(parsed.filter((l) => l?.itemId));
      }
    } catch {
      // corrupted cart — start fresh
    }
    try {
      const raw = window.localStorage.getItem(giftKey);
      if (raw) {
        const g = JSON.parse(raw) as Partial<GiftState>;
        setGift({
          gifts: Array.isArray(g.gifts) ? g.gifts.filter((x) => x?.id) : [],
          giftCodes: Array.isArray(g.giftCodes) ? g.giftCodes.filter((x) => typeof x === "string") : [],
          couponCode: typeof g.couponCode === "string" ? g.couponCode : null,
        });
      }
    } catch {
      // corrupted — start fresh
    }
    setReady(true);
  }, [storageKey, giftKey]);

  useEffect(() => {
    if (!ready) return;
    try {
      window.localStorage.setItem(giftKey, JSON.stringify(gift));
    } catch {
      // storage full/blocked — still works in-memory
    }
  }, [gift, ready, giftKey]);

  useEffect(() => {
    if (!ready) return;
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(lines));
    } catch {
      // storage full/blocked — cart still works in-memory
    }
  }, [lines, ready, storageKey]);

  const add = useCallback((line: Omit<CartLine, "quantity">) => {
    setLines((prev) => {
      const existing = prev.find((l) => l.itemId === line.itemId);
      if (existing) {
        return prev.map((l) =>
          l.itemId === line.itemId ? { ...l, quantity: l.quantity + 1 } : l
        );
      }
      return [...prev, { ...line, quantity: 1 }];
    });
  }, []);

  const remove = useCallback((itemId: string) => {
    setLines((prev) => prev.filter((l) => l.itemId !== itemId));
  }, []);

  const setQuantity = useCallback((itemId: string, quantity: number) => {
    setLines((prev) =>
      quantity <= 0
        ? prev.filter((l) => l.itemId !== itemId)
        : prev.map((l) => (l.itemId === itemId ? { ...l, quantity } : l))
    );
  }, []);

  const clear = useCallback(() => {
    setLines([]);
    setGift(NO_GIFT);
  }, []);

  const addGift = useCallback((g: Omit<GiftCartLine, "id">) => {
    const id = `g${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    setGift((prev) => ({ ...prev, gifts: [...prev.gifts, { ...g, id }].slice(0, 5) }));
  }, []);
  const removeGift = useCallback((id: string) => {
    setGift((prev) => ({ ...prev, gifts: prev.gifts.filter((g) => g.id !== id) }));
  }, []);
  const addGiftCode = useCallback((code: string) => {
    setGift((prev) => (prev.giftCodes.includes(code) ? prev : { ...prev, giftCodes: [...prev.giftCodes, code].slice(0, 5) }));
  }, []);
  const removeGiftCode = useCallback((code: string) => {
    setGift((prev) => ({ ...prev, giftCodes: prev.giftCodes.filter((c) => c !== code) }));
  }, []);
  const setCouponCode = useCallback((code: string | null) => {
    setGift((prev) => ({ ...prev, couponCode: code }));
  }, []);

  const value = useMemo(
    () => ({
      lines,
      gifts: gift.gifts,
      giftCodes: gift.giftCodes,
      couponCode: gift.couponCode,
      addGift,
      removeGift,
      addGiftCode,
      removeGiftCode,
      setCouponCode,
      count: lines.reduce((n, l) => n + l.quantity, 0) + gift.gifts.length,
      add,
      remove,
      setQuantity,
      clear,
      ready,
    }),
    [lines, gift, addGift, removeGift, addGiftCode, removeGiftCode, setCouponCode, add, remove, setQuantity, clear, ready]
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart(): CartContextValue {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error("useCart must be used inside <CartProvider>");
  return ctx;
}
