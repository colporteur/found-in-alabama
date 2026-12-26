// "We buy" on Revelry & Reverence: record collections and church
// libraries. What Todd buys and how it works, in the same terms as the
// sister shops' pages.
//
// The form is the same one the sister shops use (components/buying/
// SellForm, site "rnr"): a submission lands in the inbox under "Selling to
// me", and the buying switch on /admin/inbox/buying opens or closes it.

import type { Metadata } from "next";
import RnrPolicyPage, { RnrSection, rnrLink } from "@/components/rnr/RnrPolicyPage";
import { SITES } from "@/lib/sites";
import { SellForm } from "@/components/buying/SellForm";
import { buyingOpen } from "@/lib/buying/offers";
import { BUY_ADDRESS } from "@/lib/buying/core";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "We buy record collections and church libraries",
  description: `${SITES.rnr.name} buys record collections and church libraries in Alabama and Georgia at wholesale prices: LPs, 45s and 78s, CDs, hymnals, Bibles, theology, church histories and church cookbooks.`,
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
  "I usually reply within two days with an offer, a question, or a polite pass.",
  "If we agree and I'm covering shipping, I email you a prepaid label.",
  "I pay one third when tracking shows your package moving, and the rest once it arrives and I've looked it over. That's within two business days of delivery, often sooner.",
];

export default async function RnrWeBuyPage() {
  const open = await buyingOpen("rnr").catch(() => false);
  return (
    <RnrPolicyPage
      eyebrow="We buy"
      title="I buy record collections and church libraries"
      intro={
        <>
          Collections, accumulations and clear-outs that are too much to sell one piece at a time.{" "}
          <strong className="font-semibold">I buy in Alabama and Georgia. Collections, not single items, please.</strong> I pay wholesale prices, I
          answer every submission, and I make shipping simple.
          {open && (
            <>
              {" "}To sell, use the form below or email{" "}
              <a href={`mailto:${BUY_ADDRESS.rnr}`} className={rnrLink}>
                {BUY_ADDRESS.rnr}
              </a>{" "}
              with a few photos and your town. I usually reply within two days.
            </>
          )}
        </>
      }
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

      <RnrSection heading="Where I buy">
        <p>
          I&apos;m in Lineville, Alabama, and buy records and church libraries from sellers in Alabama and Georgia.
          Somewhere else with old paper, such as postcards, photographs or letters? My paper shop buys collections by
          mail from anywhere in the United States:{" "}
          <a href={`${SITES.tes.url}/we-buy`} className={rnrLink}>
            sell paper collections at The Ephemeral State
          </a>
          .
        </p>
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
        {open ? (
          <SellForm site="rnr" contactEmail={BUY_ADDRESS.rnr} />
        ) : (
          <p>
            I&apos;m not buying at the moment. Please check back soon, or email{" "}
            <a href={`mailto:${BUY_ADDRESS.rnr}`} className={rnrLink}>
              {BUY_ADDRESS.rnr}
            </a>
            .
          </p>
        )}
      </RnrSection>
    </RnrPolicyPage>
  );
}
