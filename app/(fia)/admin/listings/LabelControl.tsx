"use client";

// DYMO labels for the picked drafts, or every draft shown when none is
// picked. Opens the label sheet, where the store logo, the stores to
// include, lots only and single labels are chosen before printing.

export function LabelControl({ selected, shown }: { selected: string[]; shown: string[] }) {
  const ids = selected.length ? selected : shown;
  if (!ids.length) return null;
  return (
    <a
      href={`/admin/labels/print?k=${ids.map((id) => `d:${id}`).join(",")}`}
      target="_blank"
      rel="noreferrer"
      className="inline-block text-sm px-3 py-2 rounded font-medium border border-brand-ink/20 hover:border-brand-ink/50"
    >
      Print DYMO labels ({selected.length ? `${ids.length} picked` : `all ${ids.length} shown`})
    </a>
  );
}
