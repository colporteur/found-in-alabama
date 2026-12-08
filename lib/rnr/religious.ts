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
  [/\b(holy )?bibles?\b|\b(old|new) testament\b|\bscriptures?\b|\bpsalms?\b|\bgospels?\b/i, "Bible"],
  [/\bhymn(s|al|als|book)?\b|\bsacred harp\b|\bshape[- ]?note\b/i, "hymn"],
  [/\bchurch(es)?\b|\bchapel\b|\bcathedral\b|\bparish\b|\bcongregation(al)?\b|\bsunday school\b|\bvacation bible\b|\bvbs\b/i, "church"],
  [/\bjesus\b|\bchrist\b|\bchristian(s|ity)?\b|\bnativity\b|\bcrucifix(ion)?\b|\blast supper\b|\bmadonna and child\b|\bvirgin mary\b|\bholy family\b/i, "Christ"],
  [/\bmethodis[tm]\b|\bbaptists?\b|\bpresbyterian\b|\blutheran\b|\bepiscopal(ian)?\b|\bcatholic\b|\bpentecostal\b|\bchurch of (god|christ)\b|\bassembl(y|ies) of god\b|\bnazarene\b|\bmennonite\b|\bquaker\b|\bwesley(an)?\b/i, "denomination"],
  [/\bnoah'?s ark\b|\bten commandments\b|\blord'?s prayer\b|\bprayers?\b|\bpraying\b|\brosar(y|ies)\b|\bapostles?\b|\bdisciples?\b|\bguardian angel\b|\bangels?\b|\bsaints?\b|\bst\. [a-z]+ medal\b/i, "devotional"],
  [/\bpastors?\b|\bpreachers?\b|\bminister(s|ial)?\b|\bmissionar(y|ies)\b|\bevangelis[tm]\b|\brevivals?\b|\bsermons?\b|\bdevotionals?\b|\btheolog(y|ical)\b|\breligious\b|\bcommunion\b|\bbaptism(al)?\b|\bconfirmation\b/i, "ministry"],
];

// Titles where the cue word is plainly not religious.
const NOT_RELIGIOUS = /\blos angeles\b|\bangels? (baseball|stadium)\b|\bcalifornia angels\b|\banaheim angels\b|\bcharlie'?s angels\b|\bhell'?s angels\b|\bsaints? (football|nfl)\b|\bnew orleans saints\b|\bst\. louis\b|\bsaint louis\b|\bprime minister\b|\bminister of\b|\bchurch street\b|\bchurch'?s chicken\b|\bchristian dior\b|\bgospel of wealth\b/i;

/** The first religious cue in a title, or null. */
export function religiousCue(title: string | null | undefined): string | null {
  const t = String(title ?? "");
  if (!t.trim() || NOT_RELIGIOUS.test(t)) return null;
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
