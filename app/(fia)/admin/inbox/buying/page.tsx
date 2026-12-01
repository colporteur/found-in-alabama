// /admin/inbox/buying — the We buy switch and what has come in through the
// forms (WE-BUY-1). Each submission is an inbox case; this page is the
// switch plus a plain list.

import Link from "next/link";
import { buyingReady, getBuySettings, listOffers } from "@/lib/buying/offers";
import { BUY_ADDRESS, BUY_BRAND, askingText, whereText } from "@/lib/buying/core";
import { BuySwitch } from "./BuySwitch";

export const dynamic = "force-dynamic";
export const metadata = { title: "Buying" };

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "");

export default async function BuyingPage() {
  if (!(await buyingReady())) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-8">
        <Link href="/admin/inbox" className="text-sm text-brand-ink/60 hover:underline">← Inbox</Link>
        <h1 className="font-display text-3xl mt-2 mb-3">Buying</h1>
        <p className="text-sm">The We buy table isn&apos;t in this database yet, so both forms show &ldquo;not buying at the moment&rdquo;. Run <code>npm run db:migrate</code>, then reload.</p>
      </div>
    );
  }
  const [settings, offers] = await Promise.all([getBuySettings(), listOffers(60)]);
  return (
    <div className="max-w-3xl mx-auto px-4 py-8 space-y-6">
      <div>
        <Link href="/admin/inbox" className="text-sm text-brand-ink/60 hover:underline">← Inbox</Link>
        <h1 className="font-display text-3xl mt-2 mb-2">Buying</h1>
        <p className="text-sm text-brand-ink/70">
          People offering to sell to you through the We buy forms. Each one arrives in the inbox under{" "}
          <Link href="/admin/inbox?tab=needs_reply&kind=buying" className="underline">Selling to me</Link>, with an email to you. Nothing is offered or accepted until you reply.
        </p>
      </div>

      <BuySwitch initial={settings} />

      <p className="text-sm text-brand-ink/70">
        Replies to sellers go out from {BUY_ADDRESS.fia} and {BUY_ADDRESS.tes}. Both need to exist in{" "}
        <Link href="/admin/mail" className="underline">Admin → Mail</Link> as &ldquo;Site inbox + forward&rdquo;, or a seller&apos;s answer has nowhere to land.
      </p>

      <section>
        <h2 className="text-xs uppercase tracking-wider text-brand-earth mb-2">Recent submissions</h2>
        {offers.length === 0 ? (
          <p className="text-sm text-brand-ink/60 py-6 text-center border border-brand-ink/10 rounded bg-white">Nothing has come in yet.</p>
        ) : (
          <ul className="divide-y divide-brand-ink/10 border border-brand-ink/10 rounded bg-white text-sm">
            {offers.map((o) => (
              <li key={o.id}>
                <Link href={o.caseId ? `/admin/inbox/${o.caseId}` : "/admin/inbox?kind=buying"} className="flex gap-3 px-3 py-3 hover:bg-brand-ink/5">
                  {o.photos[0] ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={o.photos[0].url} alt="" loading="lazy" className="h-14 w-14 rounded object-cover shrink-0 bg-brand-ink/5" />
                  ) : (
                    <span className="h-14 w-14 rounded shrink-0 bg-brand-ink/5" />
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-3">
                      <span className="font-medium truncate">
                        {o.name}
                        <span className="ml-2 text-xs uppercase tracking-wide text-brand-earth">{BUY_BRAND[o.site].name}</span>
                      </span>
                      <span className="text-xs text-brand-ink/60 shrink-0">{when(o.submittedAt)}</span>
                    </span>
                    <span className="block">{askingText(o)}{whereText(o) ? ` · ${whereText(o)}` : ""} · {o.photos.length} photo{o.photos.length === 1 ? "" : "s"}</span>
                    <span className="block text-brand-ink/60 truncate">{o.description}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
