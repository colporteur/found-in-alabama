// Title checks for Revelry & Reverence, Stage 1. Pure.
//
// Two jobs, both only ever SUGGEST — Todd decides:
//
// 1. religiousCue(title): does this title read as religious? Used to
//    propose the per-item religious flag on items whose category is not
//    already in the store (the Noah's Ark cookie jar).
// 2. proposedSection(title): would this item belong in one of the three
//    new eBay store categories (Hymnals, Bibles, Church Cookbooks)?
//
// Both err toward suggesting too much: a wrong suggestion costs one click,
// a missed one is never seen.

const CUES: Array<[RegExp, string]> = [
  [/\b(holy )?bibles?\b|\b(old|new) testament\b|\bscriptures?\b|\bpsalms?\b/i, "Bible"],
  [/\bhymn(s|al|als|book)?\b|\bsacred harp\b|\bshape[- ]?note\b|\bgospel\b/i, "hymn"],
  [/\bchurch(es)?\b|\bchapel\b|\bcathedral\b|\bcongregation(al)?\b|\bsunday school\b|\bvacation bible\b|\bvbs\b/i, "church"],
  [/\bjesus\b|\bchrist\b|\bchristian(ity)?\b|\bnativity\b|\bcrucifix(ion)?\b|\blast supper\b|\bmadonna and child\b|\bvirgin mary\b|\bholy family\b/i, "Christ"],
  [/\bmethodis[tm]\b|\bbaptists?\b|\bpresbyterian\b|\blutheran\b|\bepiscopal(ian)?\b|\bcatholic\b|\bpentecostal\b|\bchurch of (god|christ)\b|\bassembl(y|ies) of god\b|\bnazarene\b|\bmennonite\b|\bdisciples of christ\b/i, "denomination"],
  [/\bnoah'?s ark\b|\bten commandments\b|\blord'?s prayer\b|\bprayers?\b|\bpraying\b|\brosar(y|ies)\b|\bapostles?\b|\bguardian angel\b|\bangels?\b|\bpatron saint\b|\bst\.? francis\b/i, "devotional"],
  [/\bpastors?\b|\bpreachers?\b|\bmissionar(y|ies)\b|\bevangelis[tm]\b|\b(tent|gospel|church) revival\b|\bsermons\b|\bdevotionals?\b|\btheolog(y|ical)\b|\breligious\b|\bcommunion\b|\bbaptism(al)?\b|\bconfirmation\b/i, "ministry"],
];

// Titles where the cue word is plainly not religious: teams, place names,
// people's names, institutions that only carry a church's name.
const NOT_RELIGIOUS = new RegExp(
  [
    "\\blos angeles\\b",
    "\\bangels? (baseball|stadium)\\b|\\b(california|anaheim) angels\\b|\\bcharlie'?s angels\\b|\\bhell'?s angels\\b",
    "\\bangel (sleeve|food|wing|fish|falls|island)\\b|\\bgreen angel\\b|\\bblue angels\\b",
    "\\bchurch (street|rock|hill)\\b|\\bchurch'?s chicken\\b|\\bedwin church\\b",
    "\\bcathedral (of learning|caverns|rock|city|peak|grove)\\b",
    "\\b(methodist|baptist|presbyterian|lutheran|catholic|christian) (hospital|university|college|medical)\\b",
    "\\bchristian (dior|louboutin|lacroix)\\b|\\bhans christian\\b",
    "\\bgospel of wealth\\b|\\bprayer to painkillers\\b",
  ].join("|"),
  "i"
);

// Postcards are left to The Ephemeral State: church views are scattered
// across its state and city shelves, and R&R links to its Religious
// postcards shelf instead of flagging cards one at a time.
const POSTCARD = /\bpost ?cards?\b|\brppc\b/i;

/** The first religious cue in a title, or null. */
export function religiousCue(title: string | null | undefined): string | null {
  const t = String(title ?? "");
  if (!t.trim() || POSTCARD.test(t) || NOT_RELIGIOUS.test(t)) return null;
  for (const [re, label] of CUES) if (re.test(t)) return label;
  return null;
}

export type ProposedSection = "hymnals" | "bibles" | "church-cookbooks";

export const SECTION_NAMES: Record<ProposedSection, string> = {
  hymnals: "Hymnals",
  bibles: "Bibles",
  "church-cookbooks": "Church Cookbooks",
};

const CHURCH_GROUP = /\bchurch(es)?\b|\bmethodis[tm]\b|\bbaptists?\b|\bpresbyterian\b|\blutheran\b|\bepiscopal\b|\bcatholic\b|\bparish\b|\bcongregation(al)?\b|\bw\.?m\.?u\.?\b|\bu\.?m\.?w\.?\b|\bladies'? aid\b|\baltar (guild|society)\b|\bmissionary\b|\bsunday school\b|\bsisterhood\b|\btemple\b|\bsynagogue\b|\bchurch of (god|christ)\b|\bassembl(y|ies) of god\b|\bnazarene\b|\bwomen'?s (society|circle)\b|\bcircle\b/i;
const COOKBOOK = /\bcook ?books?\b|\brecipes?\b|\bcookery\b/i;
const HYMNAL = /\bhymn(al|als|book|s)?\b|\bsacred harp\b|\bshape[- ]?note\b|\bstamps[- ]baxter\b|\bconvention (song ?book|songs)\b/i;
const SONGBOOK = /\bsong ?books?\b/i;
const SACRED = /\bgospel\b|\bsacred\b|\bchurch\b|\bsunday school\b|\brevival\b|\bvaughan\b|\bsinging convention\b|\bpraise\b|\bworship\b/i;
// A record or CD of hymns is a record, not a hymnal.
const RECORDING = /\b(lp|lps|45|78|rpm|vinyl|record|records|cd|cds|cassette|8[- ]track|album)\b/i;
const BIBLE = /\b(holy )?bibles?\b|\b(old|new) testament\b/i;
// Books about the Bible, and Bible-adjacent things, are not Bibles.
const NOT_A_BIBLE = /\bbible (stor(y|ies)|dictionary|commentary|atlas|study guide|history|handbook|quiz|games?|cover|case|stand|bookmark)\b|\bstor(y|ies) of the bible\b|\bbible belt\b|\bbible school\b|\bvacation bible\b/i;

/** Which of the three new store categories a title suggests, or null. */
export function proposedSection(title: string | null | undefined): ProposedSection | null {
  const t = String(title ?? "");
  if (!t.trim()) return null;
  if (COOKBOOK.test(t) && CHURCH_GROUP.test(t)) return "church-cookbooks";
  if (!RECORDING.test(t) && (HYMNAL.test(t) || (SONGBOOK.test(t) && SACRED.test(t)))) return "hymnals";
  if (BIBLE.test(t) && !NOT_A_BIBLE.test(t) && !RECORDING.test(t) && !COOKBOOK.test(t)) return "bibles";
  return null;
}

/** The generic category each new section grows out of. */
export const SECTION_PARENT_NAME: Record<ProposedSection, string> = {
  hymnals: "Religion",
  bibles: "Religion",
  "church-cookbooks": "Cookbooks",
};

/**
 * The two store categories a listing should carry after moving into a
 * section. The section becomes the first category. The second keeps the
 * listing's most specific other shelf (Sheet Music, Alabama, a state), and
 * falls back to the generic one it came from (Religion, Cookbooks) so it
 * stays findable there. Pure.
 */
export function movedCategories(
  current: Array<string | null | undefined>,
  sectionId: string,
  genericId: string | null
): { cat1: string; cat2: string | null } {
  const others = current.filter((c): c is string => !!c && c !== sectionId);
  const specific = others.find((c) => c !== genericId);
  return { cat1: sectionId, cat2: specific ?? others[0] ?? null };
}

// ─── The listing writers' answer (Stage 6) ──────────────────────────────────

/** What both listing writers are told about the "religious" field. */
export const RELIGIOUS_RULE =
  'religious: true when the item itself is religious in subject or use: a hymnal, Bible, devotional, sermon or theology book, church cookbook, church record or directory, gospel or sermon recording, religious figurine, plaque or jewelry. false for everything else, including a photo or view of a church building, a place or person merely named Church, Bishop, Temple or Angel, and Christmas decorations that are not religious (Santa, snowmen). It puts the item in the Revelry & Reverence store whatever shelf it is on. Postcards are never flagged; religious postcards stay on their own shelf.';

/**
 * What to store from a writer's answer. null = store nothing (no answer, or
 * a postcard said to be religious: those stay with The Ephemeral State).
 */
export function generatorFlag(title: string | null | undefined, religious: boolean | null | undefined): boolean | null {
  if (religious !== true && religious !== false) return null;
  if (religious && POSTCARD.test(String(title ?? ""))) return null;
  return religious;
}
