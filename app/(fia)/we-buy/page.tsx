// "We buy" on Found in Alabama (WE-BUY-1): what Todd buys, what he pays,
// how far he travels, and the form that sends a submission to the inbox.
// The form is hidden when the buying switch is off (/admin/inbox/buying).

import type { Metadata } from "next";
import { FIA_EMAIL } from "@/lib/business";
import { BUY_ADDRESS } from "@/lib/buying/core";
import { buyingOpen } from "@/lib/buying/offers";
import { SellForm } from "@/components/buying/SellForm";
import LinevilleMap from "@/components/buying/LinevilleMap";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Sell Alabama Collectibles & Estate Collections",
  description:
    "Found in Alabama buys collections of Alabama memorabilia, collectibles, books, records and small antiques near Lineville, Alabama. Send photos by form or email.",
};

const categories = [
  "Alabama Items",
  "Alabama Interest",
  "Items from Any Alabama College, University, or School",
  "Collectibles",
  "Books",
  "Local Cookbooks",
  "DVDs / CDs / Vinyl",
  "Video Games",
  "Vintage Photos",
  "Matchbooks",
  "Pins / Pinbacks",
  "Political Items",
  "Military Items",
  "Vintage Toys",
  "Railroad Items",
  "NOS Items",
  "Scout Items",
  "Fraternal Items",
  "Patches",
  "Jewelry",
  "Religious Items",
  "License Plates",
  "Small Antiques",
];

const link = "underline decoration-brand-yellow decoration-2 underline-offset-4";

export default async function WeBuyPage() {
  const open = await buyingOpen("fia");
  return (
    <>
      <section className="container-content py-16">
        <p className="text-xs uppercase tracking-wider text-brand-earth mb-3">
          We buy
        </p>
        <h1 className="font-marker text-4xl md:text-6xl leading-tight mb-6">
          Sell me the things
          <br />
          <span className="marker-highlight">tucked in your attic.</span>
        </h1>
        <p className="text-lg text-brand-ink/80 max-w-prose leading-relaxed">
          Found in Alabama buys collections of Alabama memorabilia,
          collectibles, books, local cookbooks, vintage photos, records and
          small antiques.{" "}
          <strong className="font-semibold">Collections, not single items, please.</strong>{" "}
          I&apos;m in Lineville, Alabama, and can drive up to an hour for
          significant collections. Smaller collections can be shipped.
        </p>
        {open && (
          <p className="mt-4 text-lg text-brand-ink/80 max-w-prose leading-relaxed">
            To sell, use the form below or email{" "}
            <a href={`mailto:${BUY_ADDRESS.fia}`} className={link}>
              {BUY_ADDRESS.fia}
            </a>{" "}
            with a few photos, your town and your asking price, if you have
            one. I usually reply within two days with an offer, a question or
            a polite pass. Looking is free, and there&apos;s no obligation.
          </p>
        )}
        {open ? (
          <div className="mt-8 flex flex-wrap gap-3">
            <a href="#sell" className="btn-primary">
              Show me what you have →
            </a>
          </div>
        ) : (
          <p className="mt-8 max-w-prose border-2 border-brand-ink rounded-lg p-5 font-medium">
            I&apos;m not buying at the moment. Please check back soon.
          </p>
        )}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/photos/estate-haul.jpg"
          alt="Boxes and items from a recent estate haul — books, ephemera, and small antiques staged for processing."
          className="w-full rounded-lg mt-10 max-h-[500px] object-cover"
        />
      </section>

      <section className="bg-white border-y border-brand-ink/10">
        <div className="container-content py-16">
          <p className="text-xs uppercase tracking-wider text-brand-earth mb-3">
            What I look for
          </p>
          <h2 className="font-marker text-3xl md:text-4xl mb-2">
            Things I buy:
          </h2>
          <p className="text-brand-ink/70 mb-8">
            And more. Not sure your collection fits? Send it anyway.
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-x-6 gap-y-2">
            {categories.map((cat) => (
              <p
                key={cat}
                className="text-sm md:text-base font-medium border-l-2 border-brand-yellow pl-3 py-1"
              >
                {cat}
              </p>
            ))}
          </div>
          <p className="mt-8 max-w-prose text-brand-ink/85 leading-relaxed">
            <span className="font-medium">Postcards, photographs, letters, advertising and other old paper?</span>{" "}
            That goes through my paper shop, which buys by mail from anywhere:{" "}
            <a href="https://theephemeralstate.com/we-buy" className={link}>
              sell paper collections at The Ephemeral State
            </a>
            .
          </p>
        </div>
      </section>

      <section className="container-content py-16">
        <p className="text-xs uppercase tracking-wider text-brand-earth mb-3">
          What I pay
        </p>
        <h2 className="font-marker text-3xl md:text-4xl mb-6">
          Second-day estate sale prices.
        </h2>
        <p className="max-w-prose text-brand-ink/85 leading-relaxed">
          I&apos;m a reseller, so I pay about what things bring on the second
          day of an estate sale, when everything left is marked down. Selling
          piece by piece yourself will bring more. Selling to me means one
          buyer, one visit, and it&apos;s done.
        </p>
      </section>

      <section className="bg-white border-y border-brand-ink/10">
        <div className="container-content py-16">
          <p className="text-xs uppercase tracking-wider text-brand-earth mb-3">
            How it works
          </p>
          <h2 className="font-marker text-3xl md:text-4xl mb-12">
            Three steps, no pressure.
          </h2>
          <div className="grid gap-8 md:grid-cols-3">
            <div>
              <p className="font-marker text-3xl text-brand-yellow-dark mb-3">01</p>
              <h3 className="font-medium text-lg mb-2">Send photos</h3>
              <p className="text-brand-ink/80 text-sm leading-relaxed">
                Use the form below: a few photos, a rough description, your
                town, and your asking price if you have one.
              </p>
            </div>
            <div>
              <p className="font-marker text-3xl text-brand-yellow-dark mb-3">02</p>
              <h3 className="font-medium text-lg mb-2">I write back</h3>
              <p className="text-brand-ink/80 text-sm leading-relaxed">
                I usually reply within two days with an offer, a question, or
                a polite pass. If we agree, we set a time that works for both
                of us.
              </p>
            </div>
            <div>
              <p className="font-marker text-3xl text-brand-yellow-dark mb-3">03</p>
              <h3 className="font-medium text-lg mb-2">Paid at pickup</h3>
              <p className="text-brand-ink/80 text-sm leading-relaxed">
                By PayPal, Venmo or check, your choice, and I haul it out. No
                commission splits, no waiting on auction sales.
              </p>
            </div>
          </div>
        </div>
      </section>

      <section className="container-content py-16">
        <p className="text-xs uppercase tracking-wider text-brand-earth mb-3">
          Where I travel
        </p>
        <h2 className="font-marker text-3xl md:text-4xl mb-6">
          Within about an hour of Lineville.
        </h2>
        <div className="grid gap-10 md:grid-cols-[minmax(0,1fr)_18rem] md:items-start">
        <div className="max-w-prose space-y-4 text-brand-ink/85 leading-relaxed">
          <p>
            For significant collections and hauls I can drive up to an hour
            from Lineville, Alabama, at a time we agree on.
          </p>
          <p>
            I&apos;m sometimes in Huntsville, Birmingham and Tuscaloosa and can
            meet there, but those trips are occasional and my time on them is
            much more limited.
          </p>
          <p>
            Farther away? Smaller collections can be shipped. If I&apos;m covering
            shipping I send a prepaid label, pay one third when tracking shows
            the package moving, and pay the rest once it arrives and I&apos;ve
            looked it over, within two business days of delivery.
          </p>
        </div>
        <LinevilleMap className="max-w-[18rem] mx-auto md:mx-0" />
        </div>
      </section>

      {open && (
        <section id="sell" className="bg-brand-yellow scroll-mt-24">
          <div className="container-content py-14">
            <h2 className="font-marker text-3xl md:text-4xl mb-2">
              Show me what you have.
            </h2>
            <p className="text-brand-ink/80 mb-8">
              No obligation on either side.
            </p>
            <div className="max-w-3xl">
              <SellForm site="fia" contactEmail={BUY_ADDRESS.fia} />
            </div>
          </div>
        </section>
      )}

      <section className="container-content py-10">
        <p className="text-brand-ink/75">
          Questions? Email{" "}
          <a href={`mailto:${FIA_EMAIL}`} className={link}>
            {FIA_EMAIL}
          </a>
          .
        </p>
      </section>
    </>
  );
}
