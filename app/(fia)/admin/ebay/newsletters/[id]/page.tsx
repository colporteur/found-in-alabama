// One eBay Store newsletter: edit the draft, approve it, or cancel it.

import Link from "next/link";
import { auth } from "@/auth";
import { notFound, redirect } from "next/navigation";
import {
  getNewsletter,
  haulCandidates,
  audienceOptions,
  welcomeCategories,
  problemsFor,
  remoteView,
} from "@/lib/ebay/newsletters";
import { EMAIL_CAMPAIGN_LABELS, type EmailCampaignType } from "@/lib/ebay/email-campaigns-core";
import { ITEM_LIMITS, type StudioType } from "@/lib/ebay/newsletter-core";
import { NewsletterEditor } from "../StudioClient";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const centralLocal = (d: Date | null) =>
  d ? d.toLocaleString("sv-SE", { timeZone: "America/Chicago" }).replace(" ", "T").slice(0, 16) : "";

export default async function NewsletterPage({ params }: { params: { id: string } }) {
  const session = await auth();
  if (!session?.user) redirect("/api/auth/signin");

  const row = await getNewsletter(params.id);
  if (!row) notFound();

  const type = row.type as EmailCampaignType;
  const [candidates, audiences, categories, problems, remote] = await Promise.all([
    row.haulSlug ? haulCandidates(row.haulSlug, 1500) : Promise.resolve([]),
    audienceOptions(type),
    type === "WELCOME" ? welcomeCategories() : Promise.resolve([]),
    row.status === "scheduled" ? Promise.resolve([]) : problemsFor(row),
    row.status === "scheduled" ? remoteView(row) : Promise.resolve(null),
  ]);

  return (
    <section className="container-content py-12">
      <div className="flex flex-wrap items-baseline justify-between gap-3 mb-6">
        <div>
          <p className="text-xs uppercase tracking-wider text-brand-earth mb-2">
            Store newsletters · {EMAIL_CAMPAIGN_LABELS[type] ?? type}
          </p>
          <h1 className="font-marker text-3xl">{row.subject || "(no subject)"}</h1>
        </div>
        <Link href="/admin/ebay/newsletters" className="text-sm text-brand-ink/60 hover:text-brand-ink">
          ← Store newsletters
        </Link>
      </div>

      {row.status === "scheduled" && (
        <div className="mb-6 bg-brand-yellow/25 border border-brand-ink/20 rounded-lg p-4 text-sm">
          <p className="font-medium">Scheduled on eBay.</p>
          <p>
            eBay says: {remote?.status ?? row.ebayStatus ?? "no status given"}
            {remote?.scheduleDate ? ` · send time ${remote.scheduleDate}` : ""}
            {row.ebayCampaignId ? ` · campaign ${row.ebayCampaignId}` : ""}
          </p>
          {remote?.error && <p className="text-red-700 mt-1">Could not read it back from eBay: {remote.error}</p>}
        </div>
      )}
      {row.lastError && (
        <p className="mb-6 border-l-4 border-red-600 bg-red-50 p-4 rounded text-sm">{row.lastError}</p>
      )}

      <NewsletterEditor
        id={row.id}
        type={row.type}
        status={row.status}
        subject={row.subject}
        message={row.message}
        audienceCodes={row.audienceCodes}
        itemIds={row.itemIds}
        categoryId={row.categoryId}
        scheduleLocal={centralLocal(row.scheduleAt)}
        candidates={candidates.map(({ itemId, title, price, imageUrl, justIn }) => ({ itemId, title, price, imageUrl, justIn }))}
        audiences={audiences}
        categories={categories}
        maxItems={ITEM_LIMITS[row.type as StudioType]?.max ?? 0}
        problems={problems}
      />

      {remote?.html && (
        <div className="mt-10">
          <h2 className="font-marker text-xl mb-3">The email as eBay will send it</h2>
          <iframe title="eBay preview" sandbox="" srcDoc={remote.html} className="w-full h-[900px] border border-brand-ink/15 rounded-lg bg-white" />
        </div>
      )}
    </section>
  );
}
