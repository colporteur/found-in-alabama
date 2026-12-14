// foundinalabama.com cart (Phase FIA-SHOP-1). Client-rendered from the
// cart context; prices and weight-based shipping come from /api/fia/quote,
// the same resolver checkout uses.

import type { Metadata } from "next";
import CartView from "./CartView";
import { giftOpen } from "@/lib/gift/settings";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Your cart",
  robots: { index: false },
};

export default async function CartPage() {
  return <CartView giftOn={await giftOpen()} />;
}
