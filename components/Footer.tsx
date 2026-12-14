import Link from "next/link";
import { giftEnabled } from "@/lib/gift/settings";
import { BUSINESS, FIA_EMAIL } from "@/lib/business";
import { marketplaces, socials, comingSoonSocials } from "@/lib/links";
import NewsletterSignup from "./NewsletterSignup";
import { SITES } from "@/lib/sites";

export default async function Footer() {
  // GIFT-1: the link shows once gift certificates are switched on.
  const giftOn = await giftEnabled();
  return (
    <footer className="border-t border-brand-ink/10 bg-brand-ink text-brand-paper mt-16">
      <div className="container-content py-12">
        <div className="grid gap-10 md:grid-cols-3">
          <div>
            <p className="font-marker text-2xl leading-tight mb-3">
              Found in{" "}
              <span className="bg-brand-yellow text-brand-ink px-2 py-1 rounded inline-block">
                Alabama
              </span>
            </p>
            <p className="text-sm text-brand-paper/80 leading-relaxed mb-4">
              Estate finds, vintage, books, ephemera, and small antiques from
              central Alabama.
            </p>
            <p className="text-sm font-medium text-brand-paper/90">
              We buy collections within about an hour of Lineville.{" "}
              <Link href="/we-buy" className="underline hover:text-brand-yellow">
                Show us what you have
              </Link>
              .
            </p>
            {/* Shown once Revelry & Reverence is live (SITES.rnr.live). */}
            {SITES.rnr.live && (
              <p className="text-sm text-brand-paper/80 mt-4">
                Sister shops:{" "}
                <a href={SITES.tes.url} className="underline hover:text-brand-yellow">
                  {SITES.tes.name}
                </a>{" "}
                for antique paper,{" "}
                <a href={SITES.rnr.url} className="underline hover:text-brand-yellow">
                  {SITES.rnr.name}
                </a>{" "}
                for records, movies, hymnals and church books.
              </p>
            )}
          </div>

          <div>
            <p className="text-xs uppercase tracking-wider text-brand-paper/50 mb-3">
              Shop the inventory
            </p>
            <ul className="space-y-2 text-sm">
              {marketplaces.map((m) => (
                <li key={m.name}>
                  <a
                    href={m.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="hover:text-brand-yellow transition-colors"
                  >
                    {m.name}
                  </a>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <p className="text-xs uppercase tracking-wider text-brand-paper/50 mb-3">
              Follow along
            </p>
            <ul className="space-y-2 text-sm">
              {socials.map((s) => (
                <li key={s.name}>
                  <a
                    href={s.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="hover:text-brand-yellow transition-colors"
                  >
                    {s.name}
                  </a>
                </li>
              ))}
              {comingSoonSocials.map((name) => (
                <li key={name} className="text-brand-paper/40">
                  {name} · coming soon
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="mt-10 pt-6 border-t border-brand-paper/20">
          <div className="grid gap-6 md:grid-cols-[1fr,auto] md:items-center">
            <div>
              <p className="text-xs uppercase tracking-wider text-brand-paper/50 mb-2">
                Monthly newsletter
              </p>
              <p className="text-sm text-brand-paper/80 leading-snug max-w-md">
                Recent hauls, current inventory, and recently sold pieces. One email a month, no spam.
              </p>
            </div>
            <NewsletterSignup source="footer" />
          </div>
        </div>

        <div className="mt-8 pt-6 border-t border-brand-paper/20 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <Link
            href="/we-buy"
            className="inline-flex items-center gap-2 text-brand-yellow font-medium hover:text-brand-yellow-light transition-colors"
          >
            Something to sell? Show us what you have →
          </Link>
          <div className="text-xs text-brand-paper/50 md:text-right space-y-1">
            <nav aria-label="Store policies" className="flex flex-wrap md:justify-end gap-x-3 gap-y-1">
              {[
                ["About", "/about"],
                ["Contact", "/contact"],
                ["Shipping", "/shipping"],
                ["Returns", "/returns"],
                ["Privacy", "/privacy"],
                ...(giftOn ? [["Gift certificates", "/gift-cards"]] : []),
              ].map(([label, href]) => (
                <Link key={href} href={href} className="hover:text-brand-yellow transition-colors">
                  {label}
                </Link>
              ))}
            </nav>
            <p>
              © {new Date().getFullYear()} Found in Alabama · Ships from{" "}
              {BUSINESS.shipsFrom} ·{" "}
              <a href={`mailto:${FIA_EMAIL}`} className="hover:text-brand-yellow transition-colors">
                {FIA_EMAIL}
              </a>
            </p>
          </div>
        </div>
      </div>
    </footer>
  );
}
