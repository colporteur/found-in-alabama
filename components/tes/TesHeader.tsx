// The Ephemeral State site header — map/postmark logo + minimal nav.
// Server component; uses tesPrefix() so links work both on the real
// domain and when previewing at /tes before DNS cutover.

import Link from "next/link";
import { tesHome, tesPrefix } from "@/lib/tes/host";
import CartLink from "@/components/tes/CartLink";
import SearchBox from "@/components/search/SearchBox";

export default function TesHeader() {
  const prefix = tesPrefix();
  const home = tesHome();

  return (
    <header className="border-b border-tes-ink/10 bg-tes-cream">
      <div className="container-content py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <Link href={home} className="inline-flex items-center shrink-0">
          {/* Map + postmark logo — the name is part of the artwork, so no
              separate text wordmark. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/tes/logo-map.png"
            alt="The Ephemeral State"
            width={800}
            height={609}
            className="h-28 w-auto sm:h-36"
          />
        </Link>
        <SearchBox site="tes" placeholder="Search the collection…" className="order-last sm:order-none w-full sm:w-64" />
        <nav className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
          <Link
            href={`${prefix}/shop/new-arrivals`}
            className="hover:underline underline-offset-4 decoration-tes-kraft decoration-2"
          >
            New arrivals
          </Link>
          <Link
            href={`${prefix}/states`}
            className="hover:underline underline-offset-4 decoration-tes-kraft decoration-2"
          >
            Browse the states
          </Link>
          <Link
            href={`${prefix}/types`}
            className="hover:underline underline-offset-4 decoration-tes-kraft decoration-2"
          >
            Browse by ephemera type
          </Link>
          <Link
            href={`${prefix}/we-buy`}
            className="hover:underline underline-offset-4 decoration-tes-kraft decoration-2"
          >
            We buy collections
          </Link>
          <a
            href="https://www.foundinalabama.com"
            target="_blank"
            rel="noopener noreferrer"
            className="text-tes-ink/60 hover:text-tes-ink hover:underline underline-offset-4 decoration-tes-kraft decoration-2"
          >
            Found in Alabama
          </a>
          <CartLink href={`${prefix}/cart`} />
        </nav>
      </div>
      {/* Keep prefix referenced so future nav additions remember to use it. */}
      <span className="hidden" data-link-prefix={prefix} />
    </header>
  );
}
