// "We buy collections" on The Ephemeral State (WE-BUY-1): what Todd buys,
// what he pays, how payment works, and the form that sends a submission to
// the inbox. The form is hidden when the buying switch is off
// (/admin/inbox/buying).

import type { Metadata } from "next";
import Link from "next/link";
import { tesHome } from "@/lib/tes/host";
import { TES_EMAIL } from "@/lib/business";
import { BUY_ADDRESS } from "@/lib/buying/core";
import { buyShipRates, buyingOpen } from "@/lib/buying/offers";
import { SellForm } from "@/components/buying/SellForm";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Sell Old Letters, Photos & Postcard Collections",
  description:
    "The Ephemeral State buys collections of old letters, photographs, postcards, advertising and other paper ephemera by mail from anywhere in the United States. Send photos by form or email.",
  alternates: { canonical: "/we-buy" },
};

const WANTED: [string, string][] = [
  ["Postcards", "real photo postcards, town and street views, roadside and motels, Halloween and other holidays, world's fairs and expositions, national parks, foreign views"],
  ["Photographs", "snapshots, studio portraits, military, railroad and transportation, places, stereoview cards, whole albums"],
  ["Advertising", "print ads, ink blotters, business and trade paper, matchbooks, bar and tobacco paper"],
  ["Travel and maps", "brochures, road maps, railroad paper, souvenir folders"],
  ["History", "political memorabilia, presidents, civil rights, military paper, NASA and space, scouting, religious items"],
  ["Everyday paper", "greeting cards, ticket stubs, sheet music, stamps and covers, letters and documents"],
  ["Places", "Alabama and Southern paper especially, but every state and foreign material too"],
];

const GOOD: string[] = [
  "One photo of the whole group, so I can see how much there is",
  "Close-ups of your 10 to 20 best pieces, with a few backs",
  "A rough count and a rough weight",
  "Anything I should know: mildew, water damage, items glued into albums",
  "Your asking price, or tick “Make me an offer”",
];

const STEPS: string[] = [
  "Send photos and a description with the form below.",
  "I usually reply within two days with an offer, a question, or a polite pass.",
  "If we agree and I'm covering shipping, I email you a prepaid label.",
  "I pay one third when tracking shows your package moving, and the rest once it arrives and I've looked it over. That's within two business days of delivery, often sooner.",
];

const h2 = "font-typewriter text-2xl md:text-3xl mt-10 mb-3";
const link = "underline underline-offset-4 hover:text-tes-kraft-dark";

export default async function TesWeBuyPage() {
  const open = await buyingOpen("tes");
  // The shipping estimate reads the shop's rate tables; without them the form simply has no estimate.
  const rates = open ? await buyShipRates().catch(() => null) : null;
  return (
    <section className="container-content py-12">
      <Link href={tesHome()} className="text-sm text-tes-ink/60 hover:text-tes-ink">
        ← Home
      </Link>
      <h1 className="font-typewriter text-3xl md:text-5xl leading-tight mt-3 mb-6">
        I buy old paper by the box.
      </h1>

      <div className="max-w-prose text-tes-ink/90 leading-relaxed text-lg">
        <p>
          The Ephemeral State buys old letters, photographs, postcards,
          advertising, business and trade paper, and other vintage paper
          ephemera.{" "}
          <strong className="font-semibold">Collections, not single items, please.</strong>{" "}
          I buy by mail from anywhere in the United States, and I&apos;m based
          in Lineville, Alabama.
        </p>
        {open && (
          <p className="mt-4">
            To sell, use the form below or email{" "}
            <a href={`mailto:${BUY_ADDRESS.tes}`} className={link}>
              {BUY_ADDRESS.tes}
            </a>{" "}
            with a few photos, a rough count, your location and your asking
            price, if you have one. I usually reply within two days with an
            offer, a question or a polite pass. Looking is free, and
            there&apos;s no obligation. It isn&apos;t an appraisal.
          </p>
        )}
        <p className="mt-4">
          Accumulations and dealer leftovers are welcome too: the albums,
          shoeboxes and file drawers that are too much to sell one piece at a
          time. I pay wholesale prices, I answer every submission, and I make
          shipping simple.
        </p>

        {!open && (
          <p className="mt-6 bg-white rounded-xl ring-1 ring-tes-ink/10 p-5 font-medium">
            I&apos;m not buying at the moment. Please check back soon.
          </p>
        )}

        <h2 className={h2}>What I&apos;m looking for</h2>
        <ul className="space-y-2">
          {WANTED.map(([name, what]) => (
            <li key={name}>
              <strong className="font-semibold">{name}:</strong> {what}
            </li>
          ))}
        </ul>

        <h2 className={h2}>What makes a good submission</h2>
        <ul className="list-disc pl-6 space-y-1">
          {GOOD.map((g) => (
            <li key={g}>{g}</li>
          ))}
        </ul>

        <h2 className={h2}>What I pay</h2>
        <p>
          I&apos;m a dealer, so I pay wholesale. Reselling paper one piece at a
          time takes scanning, research, fees and often years, and my offers
          reflect that. If you want top dollar, selling piece by piece yourself
          is the way. If you want the whole box sold this week, that&apos;s me.
        </p>

        <h2 className={h2}>How it works</h2>
        <ol className="list-decimal pl-6 space-y-2">
          {STEPS.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ol>
        <p className="mt-4 font-medium">
          Please don&apos;t ship anything until we&apos;ve agreed on a price.
        </p>

        <p className="mt-6">
          In Alabama with more than paper? See{" "}
          <a href="https://www.foundinalabama.com/we-buy" className={link}>
            Found in Alabama
          </a>
          .
        </p>
      </div>

      {open && (
        <div id="sell" className="max-w-3xl mt-12 scroll-mt-24">
          <h2 className="font-typewriter text-2xl md:text-3xl mb-4">
            Show me what you have
          </h2>
          <SellForm site="tes" contactEmail={BUY_ADDRESS.tes} rates={rates} />
        </div>
      )}

      <p className="max-w-prose mt-10 text-tes-ink/75">
        Questions? Email{" "}
        <a href={`mailto:${TES_EMAIL}`} className={link}>
          {TES_EMAIL}
        </a>
        .
      </p>
    </section>
  );
}
