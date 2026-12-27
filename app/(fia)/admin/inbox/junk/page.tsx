// /admin/inbox/junk — the junk filters (JUNK-1): the ones Todd's Junk button
// made, and the ones Claude suggests from his samples.

import Link from "next/link";
import { venueName } from "@/lib/comms/email-core";
import { junkReady, listRules, type RuleView } from "@/lib/comms/junk";
import { RuleSwitch } from "./JunkControls";

export const dynamic = "force-dynamic";

const day = (v: string | null) => (v ? new Date(v).toLocaleDateString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric" }) : "");

function Rule({ r }: { r: RuleView }) {
  return (
    <li className="px-3 py-3 text-sm">
      <span className="text-xs uppercase tracking-wide text-brand-earth">{venueName(r.venue)}</span>
      {r.sender && <span className="ml-2 text-xs text-brand-ink/60">{r.sender}</span>}
      <p className="font-medium break-words">{r.pattern}</p>
      {r.reason && <p className="text-brand-ink/70">{r.reason}</p>}
      {r.status === "suggested" ? (
        <>
          <p className="text-brand-ink/60">Would have caught {r.pastTotal} in the last 90 days.</p>
          {r.alsoCatches.length > 0 && (
            <div className="mt-1">
              <p>You didn&apos;t mark these as junk, and it would have caught them:</p>
              <ul className="list-disc pl-5 text-brand-ink/70">{r.alsoCatches.map((s) => <li key={s} className="break-words">{s}</li>)}</ul>
            </div>
          )}
        </>
      ) : (
        <details>
          <summary className={`text-brand-ink/60 ${r.recent.length ? "cursor-pointer" : "list-none"}`}>{r.caught ? `Caught ${r.caught}, last on ${day(r.lastCaught)}` : "Nothing caught yet"}</summary>
          {r.recent.length > 0 && <ul className="list-disc pl-5 text-brand-ink/70">{r.recent.map((s) => <li key={s} className="break-words">{s}</li>)}</ul>}
        </details>
      )}
      <RuleSwitch id={r.id} status={r.status} />
    </li>
  );
}

function Group({ title, rules }: { title: string; rules: RuleView[] }) {
  if (!rules.length) return null;
  return (
    <section className="mb-6">
      <h2 className="font-semibold mb-2">{title}</h2>
      <ul className="divide-y divide-brand-ink/10 border border-brand-ink/10 rounded bg-white">{rules.map((r) => <Rule key={r.id} r={r} />)}</ul>
    </section>
  );
}

export default async function JunkPage() {
  const ready = await junkReady();
  const { rules, unreviewed } = ready ? await listRules() : { rules: [], unreviewed: 0 };
  return (
    <div className="max-w-3xl mx-auto px-4 py-6">
      <Link href="/admin/inbox" className="text-sm text-brand-ink/60 hover:underline">← Inbox</Link>
      <h1 className="font-marker text-2xl mt-1 mb-3">Junk filters</h1>
      {!ready ? (
        <p className="text-sm">The junk tables aren&apos;t in this database yet. Run <code>npm run db:migrate</code>, then reload.</p>
      ) : (
        <>
          <p className="text-sm text-brand-ink/70 mb-2">
            Pressing Junk on a notice adds a filter here. A * stands for wording that changes. Filtered notices are kept, not deleted. Buyers&apos; messages, offers, returns, cases, holds and required actions are never filtered.
          </p>
          <p className="text-sm text-brand-ink/70 mb-5">
            {unreviewed > 0 ? `${unreviewed} example${unreviewed === 1 ? "" : "s"} waiting for Claude. Ask it to “review my inbox junk”; what it suggests appears here for you to turn on.` : "No new examples for Claude to review."}
          </p>
          {rules.length === 0 && <p className="text-sm text-brand-ink/60 py-8 text-center">No filters yet.</p>}
          <Group title="Suggested by Claude" rules={rules.filter((r) => r.status === "suggested")} />
          <Group title="On" rules={rules.filter((r) => r.status === "on")} />
          <Group title="Off" rules={rules.filter((r) => r.status === "off")} />
        </>
      )}
    </div>
  );
}
