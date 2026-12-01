// /admin/inbox/report — how often something goes wrong with a package
// (COMMS-6c). Counted from eBay's own notices, buyers' messages and the
// claims page; Todd can correct any row.

import Link from "next/link";
import { problemReport, REPORT_DAYS, type ProblemRow } from "@/lib/comms/problems";
import { KIND_LABEL, rateText, venueLabel, type Tally } from "@/lib/comms/problems-core";
import { ProblemControls } from "./ProblemControls";

export const dynamic = "force-dynamic";
export const metadata = { title: "Problem report" };

const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric" }) : "—");
const money = (n: number) => `$${n.toFixed(2)}`;
const SOURCE: Record<string, string> = { ebay: "eBay notice", message: "from a message — check", claim: "your claim", todd: "marked by you" };
const PERIOD: Record<number, string> = { 30: "30 days", 90: "90 days", 365: "A year" };

function Table({ title, first, rows, split }: { title: string; first: string; rows: Tally[]; split?: boolean }) {
  if (!rows.length) return null;
  return (
    <section>
      <h2 className="text-xs uppercase tracking-wider text-brand-earth mb-1">{title}</h2>
      <div className="overflow-x-auto border border-brand-ink/15 rounded bg-white">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-brand-ink/60">
              <th className="px-3 py-2 font-normal">{first}</th>
              <th className="px-3 py-2 font-normal text-right">Shipped</th>
              <th className="px-3 py-2 font-normal">With a problem</th>
              {split && <th className="px-3 py-2 font-normal">Never arrived</th>}
              {split && <th className="px-3 py-2 font-normal">Damaged</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} className="border-t border-brand-ink/10">
                <td className="px-3 py-2">{r.label}</td>
                <td className="px-3 py-2 text-right tabular-nums">{r.shipped}</td>
                <td className="px-3 py-2 tabular-nums">{rateText(r.problems, r.shipped)}</td>
                {split && <td className="px-3 py-2 tabular-nums">{rateText(r.notReceived, r.shipped)}</td>}
                {split && <td className="px-3 py-2 tabular-nums">{rateText(r.damaged, r.shipped)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Row({ p }: { p: ProblemRow }) {
  return (
    <div className="border border-brand-ink/15 rounded p-3 bg-white text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="font-medium">{p.dismissed ? "Not a problem" : KIND_LABEL[p.kind]}{p.escalated ? " · went to eBay" : ""}{p.refunded ? ` · refunded ${money(p.refunded)}` : ""}</span>
        <span className="text-brand-ink/60">{day(p.openedAt)} · {venueLabel(p.venue)}</span>
      </div>
      <p className="mt-1 truncate">{p.itemTitle ?? (p.orderRef ? `Order ${p.orderRef}` : "Item not matched")}</p>
      <div className="mt-2 flex flex-wrap items-center gap-3 text-xs">
        <span className={p.source === "message" && !p.kindBy ? "text-brand-earth" : "text-brand-ink/60"}>{p.kindBy === "todd" ? SOURCE.todd : SOURCE[p.source] ?? p.source}{p.orderId ? "" : " · not matched to a package"}</span>
        {p.caseId && <Link href={`/admin/inbox/${p.caseId}`} className="underline">Open</Link>}
        <ProblemControls id={p.id} kind={p.kind} dismissed={p.dismissed} />
      </div>
    </div>
  );
}

export default async function ReportPage({ searchParams }: { searchParams: { days?: string } }) {
  const v = await problemReport(Number(searchParams.days) || 90);
  const r = v.report;
  return (
    <div className="max-w-3xl mx-auto px-4 py-8 space-y-6">
      <div>
        <Link href="/admin/inbox" className="text-sm text-brand-ink/60 hover:underline">← Inbox</Link>
        <h1 className="font-display text-3xl mt-2 mb-2">Problem report</h1>
        <p className="text-sm text-brand-ink/70">Of the packages shipped in the period, how many had something go wrong. Read from eBay&apos;s notices, buyers&apos; messages and your claims.</p>
      </div>
      <nav className="flex flex-wrap gap-2 text-sm">
        {REPORT_DAYS.map((d) => (
          <Link key={d} href={`/admin/inbox/report?days=${d}`} className={`px-3 py-1.5 rounded-full border ${d === v.days ? "bg-brand-ink text-white border-brand-ink" : "border-brand-ink/20 hover:border-brand-ink/50"}`}>{PERIOD[d]}</Link>
        ))}
      </nav>

      {!v.ready && <p className="text-sm border border-brand-yellow bg-brand-yellow/10 rounded p-3">The report&apos;s tables aren&apos;t on this database yet. Run <code>npm run db:migrate</code> and reload.</p>}
      {v.ready && v.toScan > 0 && <p className="text-sm border border-brand-ink/15 bg-white rounded p-3">Still reading the inbox: {v.toScan} conversation{v.toScan === 1 ? "" : "s"} to go ({v.scanned} read). It reads 100 every ten minutes, so the numbers below will rise until it catches up.</p>}

      {v.ready && (
        <>
          <section className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
            <div className="border border-brand-ink/15 rounded p-3 bg-white"><div className="text-brand-ink/60">Shipped</div><div className="text-2xl tabular-nums">{r.shipped}</div></div>
            <div className="border border-brand-ink/15 rounded p-3 bg-white"><div className="text-brand-ink/60">With a problem</div><div className="text-2xl tabular-nums">{r.withProblem}</div><div className="text-xs text-brand-ink/60">{rateText(r.withProblem, r.shipped)}</div></div>
            <div className="border border-brand-ink/15 rounded p-3 bg-white"><div className="text-brand-ink/60">Refunded</div><div className="text-2xl tabular-nums">{money(r.refunded)}</div><div className="text-xs text-brand-ink/60">on eBay&apos;s refund notices</div></div>
            <div className="border border-brand-ink/15 rounded p-3 bg-white"><div className="text-brand-ink/60">Claims paid</div><div className="text-2xl tabular-nums">{money(v.claims.paidAmount)}</div><div className="text-xs text-brand-ink/60">{v.claims.tracked} tracked · {v.claims.filed} filed · {v.claims.paid} paid · {v.claims.denied} denied</div></div>
          </section>

          {r.byKind.length > 0 && (
            <section>
              <h2 className="text-xs uppercase tracking-wider text-brand-earth mb-1">What went wrong</h2>
              <div className="overflow-x-auto border border-brand-ink/15 rounded bg-white">
                <table className="w-full text-sm">
                  <thead><tr className="text-left text-brand-ink/60"><th className="px-3 py-2 font-normal">Problem</th><th className="px-3 py-2 font-normal">Packages</th><th className="px-3 py-2 font-normal text-right">Went to eBay</th><th className="px-3 py-2 font-normal text-right">Refunded</th></tr></thead>
                  <tbody>
                    {r.byKind.map((k) => (
                      <tr key={k.kind} className="border-t border-brand-ink/10">
                        <td className="px-3 py-2">{k.label}</td>
                        <td className="px-3 py-2 tabular-nums">{rateText(k.n, r.shipped)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{k.escalated || "—"}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{k.refunded ? money(k.refunded) : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          <Table title="By shipping method" first="Method" rows={r.byMethod} split />
          <Table title="By marketplace" first="Marketplace" rows={r.byVenue} />
          <Table title="By month shipped" first="Month" rows={r.byMonth} />

          <section className="text-sm text-brand-ink/70 space-y-1">
            {r.cancels > 0 && <p>{r.cancels} cancel request{r.cancels === 1 ? "" : "s"} in the period. These come before shipping, so they aren&apos;t in the rates above.</p>}
            {r.unmatched > 0 && <p>{r.unmatched} more problem{r.unmatched === 1 ? " was" : "s were"} found that couldn&apos;t be matched to a package in the ship queue (sold before Oct 9, or the buyer&apos;s name isn&apos;t on the order). They are listed below but not in the rates.</p>}
            <p>Recent weeks always look better than they are: a lost package takes a week or more to be reported.</p>
          </section>

          <section className="space-y-2">
            <h2 className="text-xs uppercase tracking-wider text-brand-earth">The problems counted</h2>
            {v.list.length === 0 && <p className="text-sm text-brand-ink/60">None found for this period.</p>}
            {v.list.map((p) => <Row key={p.id} p={p} />)}
          </section>
          {v.dismissed.length > 0 && (
            <section className="space-y-2">
              <h2 className="text-xs uppercase tracking-wider text-brand-earth">Marked &ldquo;not a problem&rdquo;</h2>
              {v.dismissed.map((p) => <Row key={p.id} p={p} />)}
            </section>
          )}
        </>
      )}
    </div>
  );
}
