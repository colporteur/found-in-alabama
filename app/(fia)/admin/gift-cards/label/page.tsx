// /admin/gift-cards/label?id=<gift certificate id>,… — the code of a printed
// gift certificate on a DYMO label (11354, 57 × 32 mm), to stick in the box
// on the blank certificate (GIFT-1).

import { dollars, longDate, showGiftCode } from "@/lib/gift/core";
import { cardsByIds } from "@/lib/gift/ledger";
import { GiftLabelSheets, type GiftLabel } from "./GiftLabelSheets";

export const dynamic = "force-dynamic";

export default async function GiftLabelPage({ searchParams }: { searchParams: { id?: string } }) {
  const ids = (searchParams.id ?? "").split(",").filter(Boolean);
  const cards = (await cardsByIds(ids)).filter((c) => c.status === "active");
  const labels: GiftLabel[] = cards.map((c) => ({
    key: c.id,
    who: `For ${c.recipientName ?? "?"}, from ${c.fromName ?? "?"}`,
    amount: dollars(c.amountCents).replace(/\.00$/, ""),
    code: showGiftCode(c.code),
    through: c.expiresAt ? longDate(new Date(c.expiresAt)) : "",
  }));
  return <GiftLabelSheets labels={labels} asked={ids.length} />;
}
