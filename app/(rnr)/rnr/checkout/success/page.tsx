// Revelry & Reverence thank-you page. Stripe redirects here after payment;
// ClearCart (shared with the other sites) empties the cart.

import type { Metadata } from "next";
import Link from "next/link";
import GiftSuccessNote from "@/components/gift/GiftSuccessNote";
import ClearCart from "@/app/(tes)/tes/checkout/success/ClearCart";
import { BUSINESS } from "@/lib/business";
import { rnrHome } from "@/lib/rnr/host";
import { SITES } from "@/lib/sites";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Order received",
  robots: { index: false },
};

export default function RnrCheckoutSuccessPage({ searchParams }: { searchParams?: { gift?: string } }) {
  return (
    <section className="container-content py-20 text-center max-w-2xl">
      <ClearCart />
      <p className="text-xs uppercase tracking-wider text-rnr-ink/60 mb-4">Order received</p>
      <h1 className="font-display uppercase text-4xl md:text-5xl leading-tight mb-5">Thank you</h1>
      <p className="text-lg text-rnr-ink/75 leading-relaxed mb-3">
        A receipt is on its way to your email. Most orders ship from Lineville within one business day, and
        you&rsquo;ll get tracking when the label prints.
      </p>
      <p className="text-sm text-rnr-ink/65 leading-relaxed mb-3">
        {SITES.rnr.name} is a sister shop of {SITES.fia.name} and {SITES.tes.name}, so your receipt and card
        statement carry those names: the receipt comes from &ldquo;The Ephemeral State / Found In Alabama&rdquo;
        and the charge reads FOUNDINAL* REVELRY.
      </p>
      <GiftSuccessNote show={searchParams?.gift === "1"} className="text-sm text-rnr-ink/70 leading-relaxed mb-3" />
      <p className="text-sm text-rnr-ink/55 mb-10">Questions about your order? Text us at {BUSINESS.phone}.</p>
      <Link
        href={rnrHome()}
        className="inline-block font-display uppercase tracking-wide px-5 py-3 rounded-md border-2 border-rnr-ink bg-rnr-yellow hover:bg-rnr-yellow-dark"
      >
        Keep shopping →
      </Link>
    </section>
  );
}
