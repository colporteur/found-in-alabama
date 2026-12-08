// Revelry & Reverence cart. The FIA cart view, pointed at the R&R checkout
// and links; prices and weight-based shipping come from /api/fia/quote,
// the same resolver checkout uses.

import type { Metadata } from "next";
import CartView from "@/app/(fia)/cart/CartView";
import { rnrHome, rnrPrefix } from "@/lib/rnr/host";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Your cart",
  robots: { index: false },
};

export default function RnrCartPage() {
  return <CartView checkoutUrl="/api/rnr/checkout" shopHref={rnrHome()} itemBase={`${rnrPrefix()}/item`} />;
}
