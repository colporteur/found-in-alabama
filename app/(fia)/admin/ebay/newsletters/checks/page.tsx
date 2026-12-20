// eBay Store newsletters — Phase 0 checks.
//
// Read-only. Pressing "Run the checks" asks eBay four kinds of question
// (audiences, existing campaigns, the report, one preview) and shows the
// answers, raw replies included. Nothing is created, scheduled or sent.
// Plan: claude/ebay-newsletter-storefront.md in the Claude project.

import Link from "next/link";
import { auth } from "@/auth";
import { redirect } from "next/navigation";
import { hasGrantedScope } from "@/lib/ebay/oauth";
import {
  runNewsletterChecks,
  firstArray,
  EMAIL_CAMPAIGN_TYPES,
  EMAIL_CAMPAIGN_LABELS,
  type CheckResult,
} from "@/lib/ebay/email-campaigns";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MARKETING_SCOPE = "https://api.ebay.com/oauth/api_scope/sell.marketing";

function text(v: unknown): string {
  if (v === null || v === undefined) return "";
  return typeof v === "string" ? v : JSON.stringify(v);
}

export default async function EbayNewslettersPage({
  searchParams,
}: {
  searchParams: { run?: string };
}) {
  const session = await auth();
  if (!session?.user) redirect("/api/auth/signin");

  const scopeOk = await hasGrantedScope(MARKETING_SCOPE);
  const checks = searchParams.run === "1" ? await runNewsletterChecks() : null;

  return (
    <section className="container-content py-12">
      <div className="flex flex-wrap items-baseline justify-between gap-3 mb-3">
        <div>
          <p className="text-xs uppercase tracking-wider text-brand-earth mb-2">
            eBay tools · Store newsletters
          </p>
          <h1 className="font-marker text-3xl md:text-4xl">Newsletter checks</h1>
        </div>
        <Link href="/admin/ebay/newsletters" className="text-sm text-brand-ink/60 hover:text-brand-ink">
          ← Store newsletters
        </Link>
      </div>

      <p className="text-brand-ink/70 mb-6 max-w-prose leading-relaxed">
        This page only reads from eBay. It asks who your newsletter audiences
        are, which campaigns already exist, and what the last 90 days of
        results look like. This page cannot create, schedule or send anything.
      </p>

      <div className="bg-white border border-brand-ink/15 rounded-lg p-5 mb-6 flex flex-wrap items-center gap-4">
        <span
          className={`text-xs uppercase tracking-wider px-2 py-1 rounded ${
            scopeOk ? "bg-brand-yellow/30" : "bg-amber-100"
          }`}
        >
          {scopeOk ? "Marketing permission on file" : "Marketing permission not on file"}
        </span>
        <Link
          href="/admin/ebay/newsletters/checks?run=1"
          prefetch={false}
          className="text-sm font-medium px-4 py-2 rounded bg-brand-ink text-white hover:bg-brand-ink/85"
        >
          {checks ? "Run the checks again" : "Run the checks"}
        </Link>
        <span className="text-xs text-brand-ink/50">About 14 calls to eBay; takes a few seconds.</span>
      </div>

      {!scopeOk && (
        <p className="mb-6 border-l-4 border-amber-400 bg-amber-50 p-4 rounded max-w-prose text-sm">
          The stored eBay sign-in does not list the marketing permission. The
          checks may still work (the app records what it asked for, not what
          eBay granted). If they fail with 403, disconnect and connect again
          at{" "}
          <Link href="/admin/ebay/sales/connect" className="underline">
            eBay connection
          </Link>
          .
        </p>
      )}

      {checks && (
        <>
          <p className="text-xs text-brand-ink/50 mb-6">
            Ran {new Date(checks.ranAt).toLocaleString("en-US", { timeZone: "America/Chicago" })} Central.
          </p>

          <h2 className="font-marker text-xl mb-3">By newsletter type</h2>
          <div className="border border-brand-ink/15 rounded-lg overflow-x-auto bg-white mb-8">
            <table className="w-full text-sm">
              <thead className="bg-brand-paper border-b border-brand-ink/10">
                <tr>
                  <th className="px-4 py-2 text-left font-medium">Type</th>
                  <th className="px-4 py-2 text-left font-medium">Audiences eBay offers</th>
                  <th className="px-4 py-2 text-left font-medium">Existing campaigns</th>
                </tr>
              </thead>
              <tbody>
                {EMAIL_CAMPAIGN_TYPES.map((type, i) => {
                  const aud = checks.audiences[i];
                  const cam = checks.campaigns[i];
                  const audiences = firstArray(aud.body, ["audiences"]);
                  const campaigns = firstArray(cam.body, ["campaigns", "emailCampaigns"]);
                  return (
                    <tr key={type} className="border-b border-brand-ink/5 align-top">
                      <td className="px-4 py-2 font-medium whitespace-nowrap">{EMAIL_CAMPAIGN_LABELS[type]}</td>
                      <td className="px-4 py-2">
                        {!aud.ok ? (
                          <Failed r={aud} />
                        ) : audiences.length === 0 ? (
                          <span className="text-brand-ink/50">None listed</span>
                        ) : (
                          <ul className="space-y-0.5">
                            {audiences.map((a, n) => (
                              <li key={n}>
                                {text(a.name) || text(a.audienceType)}{" "}
                                <span className="text-brand-ink/40 text-xs">{text(a.code)}</span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </td>
                      <td className="px-4 py-2">
                        {!cam.ok ? (
                          <Failed r={cam} />
                        ) : campaigns.length === 0 ? (
                          <span className="text-brand-ink/50">None</span>
                        ) : (
                          <ul className="space-y-0.5">
                            {campaigns.map((c, n) => (
                              <li key={n}>
                                {text(c.subject) || text(c.emailCampaignId)}{" "}
                                <span className="text-brand-ink/40 text-xs">
                                  {text(c.emailCampaignStatus)} {text(c.scheduleDate)}
                                </span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <h2 className="font-marker text-xl mb-3">Results, last 90 days</h2>
          <div className="bg-white border border-brand-ink/15 rounded-lg p-5 mb-8 text-sm">
            {checks.report.ok ? (
              <pre className="whitespace-pre-wrap break-words">{JSON.stringify(checks.report.body, null, 2)}</pre>
            ) : (
              <Failed r={checks.report} />
            )}
          </div>

          <h2 className="font-marker text-xl mb-3">What eBay sent back, word for word</h2>
          <p className="text-sm text-brand-ink/60 mb-3 max-w-prose">
            For settling the open questions (message formatting, header
            image, schedules). Open any line to see the reply.
          </p>
          <div className="space-y-2">
            {[...checks.audiences, ...checks.campaigns, checks.report, ...(checks.preview ? [checks.preview] : [])].map(
              (r, n) => (
                <details key={n} className="bg-white border border-brand-ink/15 rounded-lg px-4 py-2 text-sm">
                  <summary className="cursor-pointer">
                    <span className={r.ok ? "" : "text-red-700"}>{r.ok ? "OK" : r.error ?? "Failed"}</span> · {r.label}
                  </summary>
                  <p className="text-xs text-brand-ink/50 mt-2 break-all">GET {r.request}</p>
                  <pre className="text-xs whitespace-pre-wrap break-words mt-2 max-h-96 overflow-auto">
                    {typeof r.body === "string" ? r.body : JSON.stringify(r.body, null, 2)}
                  </pre>
                </details>
              )
            )}
          </div>
        </>
      )}
    </section>
  );
}

function Failed({ r }: { r: CheckResult }) {
  return <span className="text-red-700">{r.error ?? "Failed"}</span>;
}
