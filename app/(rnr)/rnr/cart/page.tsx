// Revelry & Reverence cart. The FIA cart view, pointed at the R&R checkout
// and links; prices and weight-based shipping come from /api/fia/quote,
// the same resolver checkout uses.

import type { Metadata } from "next";
import CartView from "@/app/(fia)/cart/CartView";
import { rnrHome, rnrPrefix } from "@/lib/rnr/host";
import { giftOpen } from "@/lib/gift/settings";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Your cart",
  robots: { index: false },
};

export default async function RnrCartPage() {
  return (
    <CartView
      checkoutUrl="/api/rnr/checkout"
      shopHref={rnrHome()}
      itemBase={`${rnrPrefix()}/item`}
      site="rnr"
      giftOn={await giftOpen()}
      giftHref={`${rnrPrefix()}/gift-cards`}
    />
  );
}
