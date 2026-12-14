// revelryandreverence.com/gift-cards (GIFT-1).

import type { Metadata } from "next";
import GiftPage, { GIFT_PAGE_DESCRIPTION } from "@/components/gift/GiftPage";
import { rnrPrefix } from "@/lib/rnr/host";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Gift certificates",
  description: GIFT_PAGE_DESCRIPTION,
  alternates: { canonical: "/gift-cards" },
};

export default function RnrGiftCardsPage() {
  return <GiftPage site="rnr" cartHref={`${rnrPrefix()}/cart`} />;
}
