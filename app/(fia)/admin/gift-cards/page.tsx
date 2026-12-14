// /admin/gift-cards — gift certificates (GIFT-1). The on/off switch, what
// is owed, every certificate sold, and the three things Todd does by hand:
// send the email again (to a corrected address if needed), mark a printed
// one as mailed, and void one.

import { adminCards, adminTotals } from "@/lib/gift/admin";
import { dollars, longDate, showGiftCode } from "@/lib/gift/core";
import { giftReady } from "@/lib/gift/ledger";
import { giftEnabled } from "@/lib/gift/settings";
import { SITES } from "@/lib/sites";
import { markMailedAction, resendAction, setEnabledAction, voidAction } from "./actions";

export const dynamic = "force-dynamic";

const day = (v: string | null) => (v ? new Date(v).toLocaleDateString("en-US", { timeZone: "America/Chicago", dateStyle: "medium" }) : "");

export default async function GiftCardsAdminPage() {
  const ready = await giftReady().catch(() => false);
  if (!ready) {
    return (
      <section className="container-content py-12 max-w-3xl">
        <h1 className="font-marker text-4xl mb-4">Gift certificates</h1>
        <p className="text-brand-ink/80">
          Not ready yet: run the migration (<code>npm run db:migrate</code>).
        </p>
      </section>
    );
  }
  const [on, totals, cards] = await Promise.all([giftEnabled(), adminTotals(), adminCards({ limit: 200 })]);
  return (
    <section className="container-content py-12">
      <h1 className="font-marker text-4xl md:text-5xl mb-2">Gift certificates</h1>
      <p className="text-sm text-brand-ink/60 mb-6 max-w-3xl">
        Sold on all three stores and good on all three. A certificate is stored money: selling one is not a sale,
        and spending one is. The code is emailed to the recipient; the buyer sees only its last four characters.
      </p>

      <div className={`rounded-lg p-4 mb-8 max-w-3xl ring-1 ${on ? "bg-green-50 ring-green-700/20" : "bg-amber-50 ring-amber-700/20"}`}>
        <p className="font-semibold mb-1">{on ? "On: customers can buy and spend gift certificates." : "Off: only you (signed in) can see the pages and the cart's code box."}</p>
        <p className="text-sm text-brand-ink/70 mb-3">
          {on
            ? "The footer link shows on each store. Certificates already sold keep working if you switch this off, but nobody can enter one in the cart until it is back on."
            : "Try a purchase yourself first: open /gift-cards on each store while signed in here. Switch it on when you're happy."}
        </p>
        <form action={setEnabledAction}>
          <input type="hidden" name="on" value={on ? "0" : "1"} />
          <button className="px-4 py-2 rounded-md bg-brand-ink text-white text-sm font-medium">{on ? "Switch off" : "Switch on for customers"}</button>
        </form>
      </div>

      <p className="text-sm mb-8 max-w-3xl">
        <span className="font-semibold">Blank certificates to print</span> (three to a sheet of cardstock, for the ones you mail):{" "}
        {(["fia", "tes", "rnr"] as const).map((k, i) => (
          <span key={k}>
            {i > 0 && " · "}
            <a href={`/admin/gift-cards/print?site=${k}`} className="underline">
              {SITES[k].name}
            </a>
          </span>
        ))}
      </p>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-8 max-w-3xl text-sm">
        <Stat label="Owed to holders" value={dollars(totals.outstandingCents)} />
        <Stat label="Sold" value={`${dollars(totals.soldCents)} (${totals.sold})`} />
        <Stat label="Spent" value={dollars(totals.redeemedCents)} />
        <Stat label="To print and mail" value={String(totals.toMail)} />
      </div>

      {cards.length === 0 ? (
        <p className="text-sm text-brand-ink/60">None sold yet.</p>
      ) : (
        <ul className="space-y-3">
          {cards.map((c) => {
            const m = (c.mailTo ?? {}) as Record<string, string | null>;
            const needsMail = c.status === "active" && c.delivery === "mail" && !c.mailedAt;
            return (
              <li key={c.id} className={`bg-white rounded-lg ring-1 p-4 text-sm ${needsMail ? "ring-amber-600" : "ring-brand-ink/10"}`}>
                <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
                  <span className="font-mono font-semibold">{showGiftCode(c.code)}</span>
                  <span>
                    {dollars(c.balanceCents)} left of {dollars(c.amountCents)}
                  </span>
                  <span className="text-xs uppercase tracking-wider text-brand-ink/50">{SITES[c.site].short}</span>
                  <span className={`text-xs font-semibold ${c.status === "active" ? "text-green-700" : "text-red-700"}`}>{c.status}</span>
                  {c.expiresAt && <span className="text-xs text-brand-ink/50">good through {longDate(new Date(c.expiresAt))}</span>}
                </div>
                <p className="mt-1">
                  For <strong>{c.recipientName}</strong>, from {c.fromName} · bought {day(c.issuedAt)} by {c.buyerName ?? "?"} &lt;{c.buyerEmail ?? "?"}&gt;
                </p>
                {c.message && <p className="text-brand-ink/60 italic mt-1">&ldquo;{c.message}&rdquo;</p>}
                <p className="mt-1">
                  {c.delivery === "mail" ? (
                    <>
                      <strong>{c.mailedAt ? `Mailed ${day(c.mailedAt)}` : "PRINT AND MAIL"}</strong> to {[m.name, m.line1, m.line2, `${m.city ?? ""}, ${m.state ?? ""} ${m.zip ?? ""}`].filter(Boolean).join(", ")}
                    </>
                  ) : c.recipientSentAt ? (
                    <>Emailed to {c.recipientEmail} on {day(c.recipientSentAt)}</>
                  ) : c.sendOn ? (
                    <>Will be emailed to {c.recipientEmail} on {longDate(c.sendOn)}</>
                  ) : (
                    <strong>Email to {c.recipientEmail} has not gone out yet (it is retried every 15 minutes)</strong>
                  )}
                  {" · "}
                  {c.buyerSentAt ? "buyer confirmed" : "buyer confirmation not sent yet"}
                </p>
                {c.status === "active" && (
                  <div className="flex flex-wrap gap-4 mt-3 items-end">
                    <form action={resendAction} className="flex gap-2 items-end">
                      <input type="hidden" name="id" value={c.id} />
                      <label className="text-xs">
                        Email the code {c.recipientSentAt ? "again" : "now"} to
                        <input name="email" type="email" placeholder={c.recipientEmail ?? "address"} className="block border border-brand-ink/25 rounded px-2 py-1 mt-1 w-64" />
                      </label>
                      <button className="px-3 py-1.5 rounded border border-brand-ink/30 text-xs">Send</button>
                    </form>
                    {needsMail && (
                      <form action={markMailedAction}>
                        <input type="hidden" name="id" value={c.id} />
                        <button className="px-3 py-1.5 rounded bg-brand-ink text-white text-xs">Mark as mailed</button>
                      </form>
                    )}
                    <form action={voidAction} className="flex gap-2 items-end ml-auto">
                      <input type="hidden" name="id" value={c.id} />
                      <label className="text-xs">
                        Void: type VOID
                        <input name="sure" autoComplete="off" className="block border border-brand-ink/25 rounded px-2 py-1 mt-1 w-24" />
                      </label>
                      <label className="text-xs">
                        Why
                        <input name="note" className="block border border-brand-ink/25 rounded px-2 py-1 mt-1 w-48" />
                      </label>
                      <button className="px-3 py-1.5 rounded border border-red-700 text-red-700 text-xs">Void</button>
                    </form>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-white rounded-lg ring-1 ring-brand-ink/10 p-3">
      <p className="text-xs uppercase tracking-wider text-brand-ink/50">{label}</p>
      <p className="font-semibold text-lg">{value}</p>
    </div>
  );
}
