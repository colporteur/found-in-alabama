// Which eBay item specifics a Revelry & Reverence product page shows, and
// in what order. Pure: see specifics-core.test.mts.
//
// eBay returns whatever the listing carries, including filler ("Type:
// Record", "Material: Vinyl", "Country of Origin"). The page shows the
// ones a record, disc or book buyer looks for, under plain labels.

/** eBay's name for the specific, then the label shown. In display order. */
const SHOWN: [string, string][] = [
  ["Artist", "Artist"],
  ["Release Title", "Title"],
  ["Record Label", "Label"],
  ["Catalog Number", "Catalog number"],
  ["Format", "Format"],
  ["Record Size", "Size"],
  ["Speed", "Speed"],
  ["Genre", "Genre"],
  ["Style", "Style"],
  ["Release Year", "Released"],
  ["Edition", "Edition"],
  ["Record Grading", "Record grade"],
  ["Sleeve Grading", "Sleeve grade"],
  ["Inlay Condition", "Inlay"],
  ["Case Type", "Sleeve or case"],
  ["Movie/TV Title", "Title"],
  ["Director", "Director"],
  ["Actor", "Cast"],
  ["Studio", "Studio"],
  ["Rating", "Rating"],
  ["Region Code", "Region"],
  ["Author", "Author"],
  ["Book Title", "Title"],
  ["Publisher", "Publisher"],
  ["Publication Year", "Published"],
  ["Language", "Language"],
  ["Topic", "Topic"],
  ["Denomination", "Denomination"],
  ["Signed", "Signed"],
  ["Features", "Features"],
];

export type DetailRow = { label: string; value: string };

const EMPTY = /^(?:n\/?a|none|unknown|not applicable|does not apply|unbranded|no)$/i;

/** Turn eBay's NameValueList into the stored shape: name -> values. */
export function toSpecificsMap(list: Array<{ name: string; values: string[] }>): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const s of list) {
    const name = String(s.name ?? "").trim();
    const values = (s.values ?? []).map((v) => String(v ?? "").trim()).filter(Boolean);
    if (name && values.length) out[name] = values.slice(0, 20);
  }
  return out;
}

/** The rows a product page shows. Empty when there is nothing worth showing. */
export function detailRows(specifics: unknown): DetailRow[] {
  if (!specifics || typeof specifics !== "object") return [];
  const byName = new Map<string, string[]>();
  for (const [k, v] of Object.entries(specifics as Record<string, unknown>)) {
    const values = (Array.isArray(v) ? v : [v]).map((x) => String(x ?? "").trim()).filter((x) => x && !EMPTY.test(x));
    if (values.length) byName.set(k.trim().toLowerCase(), values);
  }
  const rows: DetailRow[] = [];
  const seenLabel = new Set<string>();
  for (const [name, label] of SHOWN) {
    const values = byName.get(name.toLowerCase());
    // Two eBay names can share a label ("Release Title" and "Book Title"
    // are both "Title"); the first one present wins.
    if (!values || seenLabel.has(label)) continue;
    seenLabel.add(label);
    rows.push({ label, value: [...new Set(values)].join(", ").slice(0, 200) });
  }
  return rows;
}
