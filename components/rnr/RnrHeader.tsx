// Revelry & Reverence header: the window-and-record lockup, then the
// two-line list of what the store sells (the store has no tagline).

import Link from "next/link";
import { rnrHome, rnrPrefix } from "@/lib/rnr/host";
import RnrCartLink from "@/components/rnr/RnrCartLink";
import { giftEnabled } from "@/lib/gift/settings";

const LINE_1 = ["Records", "CDs", "Movies", "Sheet Music"];
const LINE_2 = [
  "Hymnals",
  "Bibles",
  "Theology",
  "Church History",
  "Church Cookbooks",
  "Church Ephemera",
  "Religious Tchotchkes",
];

export default async function RnrHeader() {
  const prefix = rnrPrefix();
  // GIFT-1: the strip and the nav link show once gift certificates are on.
  const giftOn = await giftEnabled();
  return (
    <header className="border-b-4 border-rnr-ink bg-rnr-paper">
      {giftOn && (
        <Link href={`${prefix}/gift-cards`} className="block bg-rnr-yellow text-rnr-ink text-sm text-center py-2 px-4 hover:bg-rnr-yellow-dark">
          <span aria-hidden>🎁 </span>
          <span className="font-semibold">Gift certificates</span>, delivered by email within minutes{" "}
          <span className="underline underline-offset-4 decoration-2">Send one →</span>
        </Link>
      )}
      <div className="container-content py-5 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <Link href={rnrHome()} className="inline-flex items-center shrink-0">
          {/* The name is part of the artwork, so no separate text wordmark. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/rnr/logo-full.png"
            alt="Revelry & Reverence"
            width={1600}
            height={620}
            className="h-24 w-auto sm:h-28"
          />
        </Link>
        <form action={`${prefix}/search`} method="get" role="search" className="order-last md:order-none w-full md:w-64">
          <input
            type="search"
            name="q"
            placeholder="Search the shelves…"
            aria-label="Search the store"
            className="w-full border-2 border-rnr-ink rounded-full px-4 py-1.5 text-sm bg-white focus:outline-none focus:bg-rnr-yellow/10"
          />
        </form>
        <nav className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm font-display uppercase tracking-wide">
          <Link href={`${prefix}/#shelves`} className="hover:underline underline-offset-4 decoration-rnr-yellow decoration-4">
            Shop the shelves
          </Link>
          <Link href={`${prefix}/shop/new-arrivals`} className="hover:underline underline-offset-4 decoration-rnr-yellow decoration-4">
            New arrivals
          </Link>
          <Link href={`${prefix}/we-buy`} className="hover:underline underline-offset-4 decoration-rnr-yellow decoration-4">
            We buy collections
          </Link>
          {giftOn && (
            <Link href={`${prefix}/gift-cards`} className="hover:underline underline-offset-4 decoration-rnr-yellow decoration-4">
              Gift certificates
            </Link>
          )}
          <a
            href="https://theephemeralstate.com"
            className="text-rnr-ink/60 hover:text-rnr-ink hover:underline underline-offset-4 decoration-rnr-yellow decoration-4"
          >
            The Ephemeral State
          </a>
          <a
            href="https://www.foundinalabama.com"
            className="text-rnr-ink/60 hover:text-rnr-ink hover:underline underline-offset-4 decoration-rnr-yellow decoration-4"
          >
            Found in Alabama
          </a>
          <RnrCartLink href={`${prefix}/cart`} />
        </nav>
      </div>
      <div className="bg-rnr-ink text-rnr-paper">
        <div className="container-content py-2.5 text-sm leading-relaxed">
          <p className="font-display uppercase tracking-wide">{LINE_1.join(" · ")}</p>
          <p className="text-rnr-paper/80">{LINE_2.join(" · ")}</p>
        </div>
      </div>
    </header>
  );
}
