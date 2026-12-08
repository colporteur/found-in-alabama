// "We buy" on Revelry & Reverence: record collections and church
// libraries. What Todd buys and how it works, in the same terms as the
// sister shops' pages.
//
// The submission form is not on this page yet. The We Buy portal
// (lib/buying, the inbox, the buying@ addresses) knows two sites, "fia"
// and "tes"; adding "rnr" belongs with the customer-mail work. Until then
// this page sends sellers to the Found in Alabama form.

import type { Metadata } from "next";
import RnrPolicyPage, { RnrSection, rnrLink } from "@/components/rnr/RnrPolicyPage";
import { SITES } from "@/lib/sites";

export const metadata: Metadata = {
  title: "We buy record collections and church libraries",
  description: `${SITES.rnr.name} buys record collections and church libraries at wholesale prices: LPs, 45s and 78s, CDs, hymnals, Bibles, theology, church histories and church cookbooks.`,
  alternates: { canonical: "/we-buy" },
};

const WANTED: [string, string][] = [
  ["Records", "LPs, 45s and 78s. Southern gospel and Alabama private-press records especially, plus rock, jazz, soul, classical and soundtracks"],
  ["Discs", "CDs and movies on DVD, by the box"],
  ["Sheet music and songbooks", "hymnals, shape-note and convention songbooks, sheet music"],
  ["Church libraries", "Bibles, theology, church and denominational history, sermons, devotionals, pastors' libraries"],
  ["Church cookbooks", "spiral-bound cookbooks from churches and church groups, from any state"],
  ["Church paper and keepsakes", "bulletins, programs, directories, fans, plates, pins, and other things made for or by a congregation"],
];

const GOOD: string[] = [
  "One photo of the whole group, so I can see how much there is",
  "Close-ups of your 10 to 20 best pieces",
  "A rough count and a rough weight",
  "Anything I should know: mildew, water damage, warped records, missing sleeves",
  "Your asking price, or ask me to make an offer",
];

const STEPS: string[] = [
  "Send photos and a description.",
  "I reply with an offer, a question, or a polite pass.",
  "If we agree and I'm covering shipping, I email you a prepaid label.",
  "I pay one third when tracking shows your package moving, and the rest once it arrives and I've looked it over. That's within two business days of delivery, often sooner.",
];

export default function RnrWeBuyPage() {
  const form = `${SITES.fia.url}/we-buy`;
  return (
    <RnrPolicyPage
      eyebrow="We buy"
      title="I buy record collections and church libraries"
      intro="Collections, accumulations and clear-outs that are too much to sell one piece at a time. I pay wholesale prices, I answer every submission, and I make shipping simple."
    >
      <RnrSection heading="What I'm looking for">
        <ul className="space-y-2">
          {WANTED.map(([name, what]) => (
            <li key={name}>
              <strong className="font-semibold">{name}:</strong> {what}
            </li>
          ))}
        </ul>
      </RnrSection>

      <RnrSection heading="What makes a good submission">
        <ul className="list-disc pl-6 space-y-1">
          {GOOD.map((g) => (
            <li key={g}>{g}</li>
          ))}
        </ul>
      </RnrSection>

      <RnrSection heading="What I pay">
        <p>
          I&apos;m a dealer, so I pay wholesale. Reselling one piece at a time takes photographing, research, fees and
          often years, and my offers reflect that. If you want top dollar, selling piece by piece yourself is the way.
          If you want the whole lot sold this week, that&apos;s me.
        </p>
      </RnrSection>

      <RnrSection heading="How it works">
        <ol className="list-decimal pl-6 space-y-2">
          {STEPS.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ol>
        <p className="mt-4 font-medium">Please don&apos;t ship anything until we&apos;ve agreed on a price.</p>
      </RnrSection>

      <RnrSection heading="Show me what you have">
        <p>
          Send photos and a description through the form at{" "}
          <a href={form} className={rnrLink}>
            {SITES.fia.name}
          </a>
          , our sister shop, or email{" "}
          <a href={`mailto:${SITES.rnr.email}`} className={rnrLink}>
            {SITES.rnr.email}
          </a>
          .
        </p>
      </RnrSection>
    </RnrPolicyPage>
  );
}
