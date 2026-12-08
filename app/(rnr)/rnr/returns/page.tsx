// Returns & refunds for purchases made on Revelry & Reverence. Same terms
// as foundinalabama.com and The Ephemeral State.

import type { Metadata } from "next";
import RnrPolicyPage, { RnrSection, rnrLink } from "@/components/rnr/RnrPolicyPage";
import { BUSINESS } from "@/lib/business";
import { SITES } from "@/lib/sites";

export const metadata: Metadata = {
  title: "Returns & refunds",
  description: `Return policy for ${SITES.rnr.name}: ${BUSINESS.returnDays}-day returns on items bought on this site, refunded in full to your original payment method.`,
  alternates: { canonical: "/returns" },
};

export default function RnrReturnsPage() {
  const email = SITES.rnr.email;
  return (
    <RnrPolicyPage
      eyebrow="Returns & refunds"
      title="If it isn't right, send it back"
      intro="This policy covers purchases made here on this site. If you bought from us on a marketplace like eBay, that marketplace's return process applies."
    >
      <RnrSection heading={`${BUSINESS.returnDays}-day returns`}>
        <p>
          You may return any item within {BUSINESS.returnDays} days of delivery, for any reason. Contact us first so we
          know it&rsquo;s coming, then send it back in the condition it arrived in, packed as carefully as we packed it.
        </p>
      </RnrSection>

      <RnrSection heading="Refunds">
        <p>
          Once the item is back with us, we refund the full purchase price to your original payment method, normally
          within 3 business days. If something arrives damaged or isn&rsquo;t as described, tell us right away and
          we&rsquo;ll make it right, including the return postage.
        </p>
      </RnrSection>

      <RnrSection heading="Return shipping">
        <p>
          For a change-of-mind return, the buyer pays return postage. For anything that was our mistake, such as damage
          in transit or an error in the description, we pay it.
        </p>
      </RnrSection>

      <RnrSection heading="How to start a return">
        <p>
          Email{" "}
          <a href={`mailto:${email}`} className={rnrLink}>
            {email}
          </a>{" "}
          or text{" "}
          <a href={`sms:${BUSINESS.phoneE164}`} className={rnrLink}>
            {BUSINESS.phone}
          </a>{" "}
          with your order number and we&rsquo;ll take it from there.
        </p>
      </RnrSection>
    </RnrPolicyPage>
  );
}
