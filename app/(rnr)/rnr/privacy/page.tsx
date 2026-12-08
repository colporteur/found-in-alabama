// Privacy at Revelry & Reverence. The store is run by the same business,
// on the same system, as foundinalabama.com, so this page states the short
// version and points to the full policy there rather than keeping a second
// copy that could drift.
//
// TODO before launch (Todd): read this page, and add revelryandreverence.com
// to the "Who we are" section of the full policy at foundinalabama.com/privacy.

import type { Metadata } from "next";
import RnrPolicyPage, { RnrSection, rnrLink } from "@/components/rnr/RnrPolicyPage";
import { SITES } from "@/lib/sites";

export const metadata: Metadata = {
  title: "Privacy",
  description: `What information ${SITES.rnr.name} collects, how it is used, and how to contact us about your data.`,
  alternates: { canonical: "/privacy" },
};

export default function RnrPrivacyPage() {
  const full = `${SITES.fia.url}/privacy`;
  return (
    <RnrPolicyPage eyebrow="Privacy" title="How we handle your information">
      <RnrSection heading="The short version">
        <p>
          We don&rsquo;t sell your data. We collect very little: standard server logs, whatever you choose to send us by
          text or email, and, when you buy on this site, the name, email and shipping address we need to fill your
          order. Payments are processed by Stripe; we never see your full card number.
        </p>
      </RnrSection>

      <RnrSection heading="The full policy">
        <p>
          {SITES.rnr.name} is run by the same small business, on the same system, as {SITES.fia.name}. The full privacy
          policy is kept in one place:{" "}
          <a href={full} className={rnrLink}>
            foundinalabama.com/privacy
          </a>
          .
        </p>
      </RnrSection>

      <RnrSection heading="Questions about your data">
        <p>
          Email{" "}
          <a href={`mailto:${SITES.rnr.email}`} className={rnrLink}>
            {SITES.rnr.email}
          </a>
          .
        </p>
      </RnrSection>
    </RnrPolicyPage>
  );
}
