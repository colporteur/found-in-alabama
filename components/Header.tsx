import Link from "next/link";
import FiaCartLink from "@/components/fia/FiaCartLink";
import SearchBox from "@/components/search/SearchBox";
import { giftEnabled } from "@/lib/gift/settings";

const navLinks = [
  { href: "/shop", label: "Shop" },
  { href: "/shop/new-arrivals", label: "New arrivals" },
  { href: "/we-buy", label: "We buy" },
  { href: "/journal", label: "Journal" },
  { href: "/about", label: "About" },
  { href: "/find-me", label: "Find me" },
  { href: "/contact", label: "Contact" },
];

export default async function Header() {
  // GIFT-1: the strip and the nav link show once gift certificates are on.
  const giftOn = await giftEnabled();
  return (
    <header className="border-b border-brand-ink/10 bg-brand-paper">
      {giftOn && (
        <Link href="/gift-cards" className="block bg-brand-ink text-brand-paper text-sm text-center py-2 px-4 hover:bg-brand-ink/90">
          <span aria-hidden>🎁 </span>
          <span className="font-semibold">Gift certificates</span>, delivered by email within minutes{" "}
          <span className="underline underline-offset-4 decoration-brand-yellow decoration-2">Send one →</span>
        </Link>
      )}
      <div className="container-content py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <Link href="/" className="inline-flex items-center gap-3 group">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/logo.png"
            alt="Found in Alabama"
            className="h-24 w-auto sm:h-28"
          />
          <span className="sr-only">Found in Alabama</span>
        </Link>
        <SearchBox site="fia" placeholder="Search the shop…" className="order-last sm:order-none w-full sm:w-64" />
        <nav className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
          {navLinks.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="hover:underline underline-offset-4 decoration-brand-yellow decoration-2"
            >
              {link.label}
            </Link>
          ))}
          {giftOn && (
            <Link href="/gift-cards" className="hover:underline underline-offset-4 decoration-brand-yellow decoration-2">
              Gift certificates
            </Link>
          )}
          <FiaCartLink />
        </nav>
      </div>
    </header>
  );
}
