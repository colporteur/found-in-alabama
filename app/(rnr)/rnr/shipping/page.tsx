// Shipping policy for Revelry & Reverence. The store uses the same cart,
// rates and settings as foundinalabama.com (/admin/fia-shop), so this page
// reads the same settings and tracks whatever Todd sets there.

import type { Metadata } from "next";
import Link from "next/link";
import RnrPolicyPage, { RnrSection, rnrLink } from "@/components/rnr/RnrPolicyPage";
import { getFiaShipSettings } from "@/lib/fia/settings";
import { BUSINESS } from "@/lib/business";
import { rnrPrefix } from "@/lib/rnr/host";
import { SITES } from "@/lib/sites";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Shipping",
  description: `Shipping for ${SITES.rnr.name}: USPS Media Mail for records, discs and books, USPS Ground Advantage for everything else. Combined shipping, US addresses only.`,
  alternates: { canonical: "/shipping" },
};

const fmt = (n: number) => `$${n.toFixed(2)}`;

export default async function RnrShippingPage() {
  const s = await getFiaShipSettings();
  const lowest = (t: { price: number }[]) => (t.length > 0 ? Math.min(...t.map((r) => r.price)) + s.handling : null);
  const ground = lowest(s.groundTable);
  const media = lowest(s.mediaTable);
  const maxLb = Math.round(s.maxItemWeightOz / 16);
  const email = SITES.rnr.email;

  return (
    <RnrPolicyPage
      eyebrow="Shipping"
      title="How your order gets to you"
      intro={`We pack every order by hand and ship it by USPS from ${BUSINESS.shipsFrom}. Every item page shows its shipping cost before you add it to your cart.`}
    >
      <RnrSection heading="What it costs">
        <ul className="list-disc ml-5 space-y-2">
          {media != null && (
            <li>
              <span className="font-medium">Records, CDs, movies and books:</span> USPS Media Mail by weight, from{" "}
              {fmt(media)}.
            </li>
          )}
          {ground != null && (
            <li>
              <span className="font-medium">Everything else:</span> USPS Ground Advantage by weight, from {fmt(ground)}.
            </li>
          )}
          <li>
            <span className="font-medium">Sheet music and other small paper:</span> {fmt(s.envelopePrice)} in a stamped
            envelope, or {fmt(s.flatPrice)} in a stiffened 12&times;15 flat, plus {fmt(s.mailAdditional)} for each extra
            piece. These go First-Class Mail without tracking
            {s.mailMaxSubtotal > 0 && <>; orders over {fmt(s.mailMaxSubtotal)} ship as a tracked parcel instead</>}.
          </li>
        </ul>
        <p className="mt-3">
          Several items ship together in one package, priced on the combined weight, so the second item costs much less
          than the first.
          {s.freeAt > 0 && <> Orders of {fmt(s.freeAt)} or more ship free.</>}
        </p>
      </RnrSection>

      <RnrSection heading="When it ships">
        <p>
          Orders usually ship the next business day, and always within {BUSINESS.handlingDays.max} business days.
        </p>
      </RnrSection>

      <RnrSection heading="Delivery time">
        <p>Most packages arrive 2&ndash;5 business days after they ship. Media Mail can take up to 8.</p>
      </RnrSection>

      <RnrSection heading="Where we ship">
        <p>
          United States addresses only. Pieces heavier than about {maxLb} lb or longer than {s.maxItemSideIn}&Prime; on
          a side can&rsquo;t be bought here. Their item page links to our eBay listing instead, where shipping is
          calculated for your address.
        </p>
      </RnrSection>

      <RnrSection heading="Something went wrong?">
        <p>
          If a package hasn&rsquo;t arrived or showed up damaged, email{" "}
          <a href={`mailto:${email}`} className={rnrLink}>
            {email}
          </a>{" "}
          or text {BUSINESS.phone}, and see our{" "}
          <Link href={`${rnrPrefix()}/returns`} className={rnrLink}>
            returns policy
          </Link>
          .
        </p>
      </RnrSection>
    </RnrPolicyPage>
  );
}
