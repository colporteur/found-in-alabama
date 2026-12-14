// GIFT-1: printed gift certificates waiting to be mailed, shown at the top
// of the ship page (and nowhere when there are none). They are stamp mail,
// so they don't go through sale detection or Pirate Ship: print the two
// DYMO labels, stick the code label on a blank certificate, mail it, and
// mark it mailed (which emails the buyer).

import { dollars } from "@/lib/gift/core";
import { cardsToMail } from "@/lib/gift/ledger";
import { SITES } from "@/lib/sites";
import { markMailedAction } from "./actions";

export default async function GiftToMail() {
  const cards = await cardsToMail().catch(() => []);
  if (!cards.length) return null;
  const ids = cards.map((c) => c.id).join(",");
  return (
    <div className="mb-6 rounded-lg border-2 border-amber-500 bg-amber-50 p-4 text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-3 mb-2">
        <p className="font-semibold">
          🎁 {cards.length} gift certificate{cards.length === 1 ? "" : "s"} to print and mail
        </p>
        <p className="flex flex-wrap gap-4">
          {cards.length > 1 && (
            <>
              <a href={`/admin/gift-cards/label?id=${ids}`} className="underline">All code labels</a>
              <a href={`/admin/labels/address?gift=${ids}`} className="underline">All address labels</a>
            </>
          )}
          <a href="/admin/gift-cards" className="underline">Gift certificates</a>
        </p>
      </div>
      <ul className="space-y-2">
        {cards.map((c) => {
          const m = (c.mailTo ?? {}) as Record<string, string | null>;
          return (
            <li key={c.id} className="bg-white rounded ring-1 ring-brand-ink/10 p-3 flex flex-wrap items-center gap-x-4 gap-y-2">
              <span className="font-semibold">{dollars(c.amountCents)}</span>
              <span className="text-xs uppercase tracking-wider text-brand-ink/50">{SITES[c.site].short}</span>
              <span className="flex-1 min-w-[16rem]">
                For <strong>{c.recipientName}</strong>, from {c.fromName}
                <span className="block text-brand-ink/60">
                  Mail to {[m.name, m.line1, m.line2, `${m.city ?? ""}, ${m.state ?? ""} ${m.zip ?? ""}`].filter(Boolean).join(", ")}
                </span>
                {c.message && <span className="block text-brand-ink/60 italic">&ldquo;{c.message}&rdquo;</span>}
              </span>
              <a href={`/admin/gift-cards/print?site=${c.site}`} className="underline">Blank certificate</a>
              <a href={`/admin/gift-cards/label?id=${c.id}`} className="underline">Code label</a>
              <a href={`/admin/labels/address?gift=${c.id}`} className="underline">Address label</a>
              <form action={markMailedAction}>
                <input type="hidden" name="id" value={c.id} />
                <button className="px-3 py-1.5 rounded bg-brand-ink text-white text-xs">Mark as mailed</button>
              </form>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
