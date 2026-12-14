// GIFT-1: the gift certificate page, the same on all three stores apart
// from the look. Until Todd switches the feature on (/admin/gift-cards) it
// is a not-found page for everyone but a signed-in admin.

import { notFound } from "next/navigation";
import GiftForm from "./GiftForm";
import { SITES } from "@/lib/sites";
import { GIFT_MAX_CENTS, GIFT_MIN_CENTS, GIFT_VALID_YEARS, centralDay, type GiftSite } from "@/lib/gift/core";
import { giftOpen } from "@/lib/gift/settings";

const LOOK: Record<GiftSite, { eyebrow: string; h1: string; lead: string; list: string; small: string }> = {
  fia: {
    eyebrow: "text-xs uppercase tracking-wider text-brand-earth mb-3",
    h1: "font-marker text-4xl md:text-5xl leading-tight mb-4",
    lead: "text-lg text-brand-ink/80 leading-relaxed mb-6 max-w-prose",
    list: "text-sm text-brand-ink/75 space-y-1 mb-8 list-disc pl-5 max-w-prose",
    small: "text-xs text-brand-ink/55 leading-relaxed mt-6 max-w-prose",
  },
  tes: {
    eyebrow: "text-xs uppercase tracking-[0.2em] text-tes-stamp mb-3",
    h1: "font-typewriter text-4xl md:text-5xl leading-tight mb-4",
    lead: "text-lg text-tes-ink/80 leading-relaxed mb-6 max-w-prose",
    list: "text-sm text-tes-ink/75 space-y-1 mb-8 list-disc pl-5 max-w-prose",
    small: "text-xs text-tes-ink/55 leading-relaxed mt-6 max-w-prose",
  },
  rnr: {
    eyebrow: "text-xs uppercase tracking-wider text-rnr-ink/60 mb-3",
    h1: "font-display uppercase text-4xl md:text-5xl leading-tight mb-4",
    lead: "text-lg text-rnr-ink/80 leading-relaxed mb-6 max-w-prose",
    list: "text-sm text-rnr-ink/75 space-y-1 mb-8 list-disc pl-5 max-w-prose",
    small: "text-xs text-rnr-ink/55 leading-relaxed mt-6 max-w-prose",
  },
};

const host = (url: string) => url.replace(/^https?:\/\/(www\.)?/, "");

export const GIFT_PAGE_DESCRIPTION = "Gift certificates delivered by email within minutes, or printed and mailed free. Any amount from $15.";

export default async function GiftPage({ site, cartHref }: { site: GiftSite; cartHref: string }) {
  if (!(await giftOpen())) notFound();
  const look = LOOK[site];
  const store = SITES[site];
  const others = (Object.keys(SITES) as GiftSite[]).filter((k) => k !== site && SITES[k].live).map((k) => `${SITES[k].name} (${host(SITES[k].url)})`);
  return (
    <section className="container-content py-12 max-w-3xl">
      <p className={look.eyebrow}>Gift certificates</p>
      <h1 className={look.h1}>Give them the hunt.</h1>
      <p className={look.lead}>
        A {store.name} gift certificate, <strong>delivered by email within minutes</strong>. Send it now, on a date you
        pick, or have us mail a printed one.
      </p>
      <ul className={look.list}>
        <li>
          Any amount from ${GIFT_MIN_CENTS / 100} to ${GIFT_MAX_CENTS / 100}.
        </li>
        <li>It goes to whatever address you give us, and you get a confirmation that it was sent.</li>
        <li>It pays for items and shipping, and whatever isn&rsquo;t used stays on it.</li>
        <li>
          Good for {GIFT_VALID_YEARS} years, with no fees.
        </li>
      </ul>
      <GiftForm site={site} cartHref={cartHref} today={centralDay()} />
      <p className={look.small}>
        Gift certificates are good for merchandise and shipping at {host(store.url)}
        {others.length ? `, and also at our other shops: ${others.join(" and ")}` : ""}. Valid for {GIFT_VALID_YEARS}{" "}
        years from the day they are sent. No fees. Not valid on eBay or other marketplaces. Not redeemable for cash
        except where the law requires. A gift certificate can&rsquo;t be used to buy another gift certificate. Most
        emailed certificates arrive within minutes; once in a while we take a closer look at an order first.
      </p>
    </section>
  );
}
