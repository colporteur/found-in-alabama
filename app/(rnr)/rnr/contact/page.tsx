// Contact Revelry & Reverence.

import type { Metadata } from "next";
import Link from "next/link";
import RnrPolicyPage, { RnrSection, rnrLink } from "@/components/rnr/RnrPolicyPage";
import { BUSINESS } from "@/lib/business";
import { rnrPrefix } from "@/lib/rnr/host";
import { SITES } from "@/lib/sites";

export const metadata: Metadata = {
  title: "Contact",
  description: `How to reach ${SITES.rnr.name}: email or text. Based in ${BUSINESS.shipsFrom}.`,
  alternates: { canonical: "/contact" },
};

export default function RnrContactPage() {
  const prefix = rnrPrefix();
  return (
    <RnrPolicyPage eyebrow="Contact" title="How to reach us">
      <RnrSection heading="Email or text">
        <p>
          Email{" "}
          <a href={`mailto:${SITES.rnr.email}`} className={rnrLink}>
            {SITES.rnr.email}
          </a>{" "}
          or text{" "}
          <a href={`sms:${BUSINESS.phoneE164}`} className={rnrLink}>
            {BUSINESS.phone}
          </a>
          . For a question about an order, include your order number.
        </p>
      </RnrSection>

      <RnrSection heading="Where we are">
        <p>
          {SITES.rnr.name} is an online store. Orders ship from {BUSINESS.shipsFrom}; there is no storefront to visit.
        </p>
      </RnrSection>

      <RnrSection heading="Common questions">
        <ul className="list-disc ml-5 space-y-1">
          <li>
            <Link href={`${prefix}/shipping`} className={rnrLink}>
              Shipping
            </Link>
          </li>
          <li>
            <Link href={`${prefix}/returns`} className={rnrLink}>
              Returns &amp; refunds
            </Link>
          </li>
          <li>
            <Link href={`${prefix}/we-buy`} className={rnrLink}>
              Selling a record collection or a church library
            </Link>
          </li>
        </ul>
      </RnrSection>
    </RnrPolicyPage>
  );
}
