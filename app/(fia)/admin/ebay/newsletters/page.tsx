// eBay Store newsletters — the studio. Drafts are built here from journal
// hauls and Just-in listings; one reaches eBay only when Todd opens it and
// presses "Approve and schedule".

import Link from "next/link";
import { auth } from "@/auth";
import { redirect } from "next/navigation";
import { listNewsletters, haulOptions, type HaulOption, type NewsletterRow } from "@/lib/ebay/newsletters";
import { EMAIL_CAMPAIGN_LABELS, type EmailCampaignType } from "@/lib/ebay/email-campaigns-core";
import { JUST_IN_DAYS } from "@/lib/ebay/newsletter-core";
import { NewDraftButton } from "./StudioClient";

export const dynamic = "force-dynamic";

const central = (d: Date | null) =>
  d ? d.toLocaleString("en-US", { timeZone: "America/Chicago", dateStyle: "medium", timeStyle: "short" }) + " Central" : "—";

const STATUS_WORDS: Record<string, string> = {
  draft: "Draft",
  scheduled: "Scheduled on eBay",
  cancelled: "Cancelled",
  failed: "eBay refused it",
};

export default async function NewsletterStudioPage() {
  const session = await auth();
  if (!session?.user) redirect("/api/auth/signin");

  let rows: NewsletterRow[] = [];
  let hauls: HaulOption[] = [];
  let setupError: string | null = null;
  try {
    [rows, hauls] = await Promise.all([listNewsletters(), haulOptions()]);
  } catch (e) {
    setupError = e instanceof Error ? e.message : String(e);
  }

  return (
    <section className="container-content py-12">
      <div className="flex flex-wrap items-baseline justify-between gap-3 mb-3">
        <div>
          <p className="text-xs uppercase tracking-wider text-brand-earth mb-2">eBay tools · Store newsletters</p>
          <h1 className="font-marker text-3xl md:text-4xl">Store newsletters</h1>
        </div>
        <div className="flex gap-4 text-sm">
          <Link href="/admin/ebay/newsletters/checks" className="text-brand-ink/60 hover:text-brand-ink">
            eBay checks
          </Link>
          <Link href="/admin/ebay" className="text-brand-ink/60 hover:text-brand-ink">
            ← eBay tools
          </Link>
        </div>
      </div>

      <p className="text-brand-ink/70 mb-8 max-w-prose leading-relaxed">
        Drafts are written here from your journal hauls. Nothing goes to eBay
        until you open a draft and approve it, and an approved newsletter is
        scheduled at least a day ahead so you can still cancel it.
      </p>

      {setupError && (
        <p className="mb-8 border-l-4 border-amber-400 bg-amber-50 p-4 rounded max-w-prose text-sm">
          The newsletter table is not there yet. Run the database migration
          (0077), then reload. ({setupError.slice(0, 160)})
        </p>
      )}

      <h2 className="font-marker text-xl mb-3">Start a draft</h2>
      <div className="grid md:grid-cols-2 gap-4 mb-10">
        <div className="bg-white border border-brand-ink/15 rounded-lg p-5">
          <h3 className="font-medium mb-1">Haul issue</h3>
          <p className="text-sm text-brand-ink/60 mb-3">
            eBay&apos;s &quot;New products &amp; collections&quot;. One journal haul and up to twelve of its
            items first listed in the last {JUST_IN_DAYS} days. Recreates are left out.
          </p>
          {hauls.length === 0 ? (
            <p className="text-sm text-brand-ink/50">No journal haul has Just-in items on eBay right now.</p>
          ) : (
            <ul className="space-y-2">
              {hauls.slice(0, 6).map((h) => (
                <li key={h.slug} className="flex items-center justify-between gap-3 text-sm">
                  <span>
                    {h.title} <span className="text-brand-ink/50">· {h.justInCount} Just in</span>
                  </span>
                  <NewDraftButton type="ITEM_SHOWCASE" haulSlug={h.slug} label="Draft" />
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="bg-white border border-brand-ink/15 rounded-lg p-5">
          <h3 className="font-medium mb-1">Welcome</h3>
          <p className="text-sm text-brand-ink/60 mb-3">
            Goes to each new subscriber. eBay picks the items itself from one store category you choose.
            Set it up once.
          </p>
          <NewDraftButton type="WELCOME" label="Draft the Welcome" />
          <p className="text-xs text-brand-ink/50 mt-4">
            Sale, order-discount and coupon newsletters come next, once the first haul issue has shown how eBay
            handles them.
          </p>
        </div>
      </div>

      <h2 className="font-marker text-xl mb-3">Newsletters</h2>
      {rows.length === 0 ? (
        <p className="text-sm text-brand-ink/50">None yet.</p>
      ) : (
        <div className="border border-brand-ink/15 rounded-lg overflow-x-auto bg-white">
          <table className="w-full text-sm">
            <thead className="bg-brand-paper border-b border-brand-ink/10">
              <tr>
                <th className="px-4 py-2 text-left font-medium">Subject</th>
                <th className="px-4 py-2 text-left font-medium">Type</th>
                <th className="px-4 py-2 text-left font-medium">Status</th>
                <th className="px-4 py-2 text-left font-medium">Send time</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-b border-brand-ink/5">
                  <td className="px-4 py-2">
                    <Link href={`/admin/ebay/newsletters/${r.id}`} className="underline">
                      {r.subject || "(no subject)"}
                    </Link>
                  </td>
                  <td className="px-4 py-2">{EMAIL_CAMPAIGN_LABELS[r.type as EmailCampaignType] ?? r.type}</td>
                  <td className="px-4 py-2">
                    <span className={r.status === "scheduled" ? "bg-brand-yellow/40 px-2 py-0.5 rounded" : r.status === "failed" ? "text-red-700" : ""}>
                      {STATUS_WORDS[r.status] ?? r.status}
                    </span>
                  </td>
                  <td className="px-4 py-2 whitespace-nowrap">{central(r.scheduleAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
