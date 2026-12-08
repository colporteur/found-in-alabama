// About Revelry & Reverence: who sells, what, and from where.

import type { Metadata } from "next";
import RnrPolicyPage, { RnrSection, rnrLink } from "@/components/rnr/RnrPolicyPage";
import { BUSINESS } from "@/lib/business";
import { SITES } from "@/lib/sites";

export const metadata: Metadata = {
  title: "About",
  description: `${SITES.rnr.name} sells records, CDs, movies and sheet music alongside hymnals, Bibles, theology, church history and church cookbooks, shipped from ${BUSINESS.shipsFrom}.`,
  alternates: { canonical: "/about" },
};

export default function RnrAboutPage() {
  return (
    <RnrPolicyPage eyebrow="About" title={`About ${SITES.rnr.name}`}>
      <RnrSection heading="What's here">
        <p>
          Records, CDs, movies and sheet music, alongside hymnals, Bibles, theology, church history, church cookbooks,
          church ephemera and the odd religious keepsake. It is one store: Southern gospel LPs and Alabama church
          cookbooks turn up in the same estates and come home in the same boxes.
        </p>
      </RnrSection>

      <RnrSection heading="Who runs it">
        <p>
          {BUSINESS.owner} finds, photographs, describes, packs and ships everything from {BUSINESS.shipsFrom}.{" "}
          {SITES.rnr.name} is part of the same small business as{" "}
          <a href={SITES.fia.url} className={rnrLink}>
            {SITES.fia.name}
          </a>{" "}
          (the whole store) and{" "}
          <a href={SITES.tes.url} className={rnrLink}>
            {SITES.tes.name}
          </a>{" "}
          (antique paper, state by state). Many of the same items are also listed on eBay; each item page links to its
          listing there.
        </p>
      </RnrSection>

      <RnrSection heading="Get in touch">
        <p>
          Email{" "}
          <a href={`mailto:${SITES.rnr.email}`} className={rnrLink}>
            {SITES.rnr.email}
          </a>{" "}
          or text {BUSINESS.phone}.
        </p>
      </RnrSection>
    </RnrPolicyPage>
  );
}
