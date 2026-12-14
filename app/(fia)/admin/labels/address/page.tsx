// /admin/labels/address?tes=<order id>,…&ship=<package id>,… — buyer address
// labels for the DYMO (11354, 57 × 32 mm), from the TES orders page and the
// ship page. &gift=<gift certificate id>,… adds the mail-to address of a
// printed gift certificate (GIFT-1).

import { addressLabels, addressLines } from "@/lib/labels/address";
import { cardsByIds } from "@/lib/gift/ledger";
import { AddressSheets } from "./AddressSheets";

export const dynamic = "force-dynamic";

export default async function AddressLabelPage({ searchParams }: { searchParams: { tes?: string; ship?: string; gift?: string } }) {
  const split = (v?: string) => (v ?? "").split(",").filter(Boolean);
  const labels = await addressLabels(split(searchParams.tes), split(searchParams.ship));
  const gifts = split(searchParams.gift);
  if (gifts.length) {
    for (const c of await cardsByIds(gifts).catch(() => [])) {
      const m = c.mailTo;
      if (c.delivery !== "mail" || !m) continue;
      labels.push({ key: `g:${c.id}`, lines: addressLines(m.name ?? c.recipientName, { line1: m.line1, line2: m.line2, city: m.city, state: m.state, postal_code: m.zip }) });
    }
  }
  return <AddressSheets labels={labels} />;
}
