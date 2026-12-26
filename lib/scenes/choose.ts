// Which scene, if any, suits a listing. Pure; tested in scenes.test.mts.
//
// Two steps: RULES (kind of thing → scene family), then pickScene (true size
// and orientation → the picture within the family). To add a scene later,
// add its pictures to lib/scenes/plates and a line to RULES.
import type { Scene } from "./types";

export type Listing = {
  title: string;
  /** Names of its eBay store categories. */
  storeCategories: string[];
  /** eBay's own category name. */
  siteCategory: string;
  /** Pieces in the lot, or 1. */
  pieces: number;
};

/** Kinds of scene, each with its own switch at /admin/scenes. */
export const FAMILIES = [
  { key: "easel", name: "Postcard on an easel" },
  { key: "wall6", name: "Wall of six (postcard lots)" },
  { key: "mantel", name: "Holiday mantel (Christmas cards and postcards)" },
  { key: "card", name: "Greeting card on a ledge" },
  { key: "dresser", name: "Old photo in a dresser frame" },
  { key: "photowall", name: "Family photo wall (lots of six or more photos)" },
  { key: "mag", name: "Magazine or newspaper on a ledge" },
  { key: "piano", name: "Sheet music on a piano" },
  { key: "ad", name: "Framed ad" },
  { key: "bar", name: "Framed ad above a home bar (movies, drinks, tobacco)" },
  { key: "garage", name: "Framed ad in a garage (cars, gas, tools)" },
  { key: "kitchen", name: "Framed ad in a kitchen (food, soap, stoves)" },
  { key: "study", name: "Framed on a study wall (maps, Alabama paper)" },
  { key: "shadow", name: "Shadow box (wartime letters)" },
] as const;
export type Family = (typeof FAMILIES)[number]["key"];

/** Families that borrow another family's pictures. */
const PLATES: Partial<Record<Family, string>> = { photowall: "wall6" };

/** How a family shows a piece, which decides how clean its edges must be. */
export const MATTED: Partial<Record<Family, "ad" | "photo">> = {
  ad: "ad", bar: "ad", garage: "ad", kitchen: "ad", study: "ad", shadow: "photo", dresser: "photo", photowall: "photo",
};
export const SIX: ReadonlySet<string> = new Set(["wall6", "photowall"]);

/** Not a scene: the switch for older postcards (older.ts), kept in the same "off" list. */
export const OLDER = { key: "older", name: "Older postcards, at standard postcard size when the photo has no scale" } as const;

const isPostcard = (l: Listing) => /post\s?card/i.test(l.siteCategory) || /\b(rppc|post\s?cards?)\b/i.test(l.title);
const AD_SHELVES = /^(print ads|advertising ephemera|automotive advertising)$/i;

/** Things that don't hang flat, or that Todd left out (patterns, brochures). */
const NOT_ONE_CARD = /\b(sewing|folders?|fold-?outs?|accordion|booklets?|albums?|stand[\s-]?ups?)\b/i;
const NOT_FLAT =
  /\b(sewing|patterns?|brochures?|booklets?|books?|catalogs?|catalogues?|pamphlets?|leaflets?|folders?|fold-?outs?|accordion|albums?|almanacs?|envelopes?|match\s?(books?|covers?|box(es)?)|notebooks?|pads?|calendars?|pencils?|pens?|stand[\s-]?ups?|die[\s-]?cuts?|tins?|signs?|manuals?|magazines?|spinners?|samples?|packages?|boxe?s?|wrappers?)\b/i;

/** Pieces in a listing that isn't an FIA lot, from its title. Strict on
 *  purpose: "Route 70 Scene Postcard" and "Ser 541 Postcard" are one card. */
export function titlePieces(title: string): number {
  const m = /\b(?:lot|set|group|pair)\s+(?:of\s+)?(\d{1,4})\b/i.exec(title) ?? /\b(\d{1,4})\s*(?:pcs?|pieces?|card)?\s+lot\b/i.exec(title);
  if (m) return Math.max(1, Number(m[1]));
  return /\b(lot|pair|post\s?cards|rppcs|photos|ads|cards)\b/i.test(title) ? 2 : 1;
}

export const CHRISTMAS = /\b(christmas|xmas|x-mas|santa|noel|yule(tide)?|nativity)\b/i;
/** Cards that aren't a flat rectangle, going by the title. */
const SHAPED = /\b(die[\s-]?cut|pop[\s-]?up|fold(ing|[\s-]?out)|mechanical|3-?d|stand[\s-]?up|honeycomb|booklet|folder|box(ed)?|cross[\s-]?stitch|calendar)\b/i;
const MOVIE_BAR = /\b(movie|film|cinema|theat(re|er)|herald|beer|ale|whisk(e)?y|bourbon|vodka|gin|rum|wines?|liquor|brew(ery|ing)|cocktails?|cigarettes?|cigars?|tobacco)\b/i;
const GARAGE = /\b(gas(oline)?|motor\s?(oil|cycles?|s)?|texaco|exxon|esso|gulf|shell|sinclair|tires?|trucks?|van lines|cars?|autos?|automobiles?|ford|chevrolet|chevy|buick|dodge|pontiac|cadillac|oldsmobile|plymouth|chrysler|harley|tractors?|tools?|hardware|spark plugs?|batter(y|ies))\b/i;
const KITCHEN = /\b(recipes?|hams?|raisins?|prunes?|coffee|tea|hamburgers?|foods?|soups?|bread|flour|milk|dairy|butter|cheese|cakes?|cereal|range|stoves?|refrigerators?|soaps?|laundry|detergent|kitchens?|coca[\s-]?cola|coke|pepsi|sodas?|colas?|candy|gum|kellogg'?s?|heinz|pillsbury)\b/i;
const WAR_LETTER = (t: string) =>
  /\b(letters?|covers?|telegrams?|v-?mail)\b/i.test(t) && /\b(ww\s?(i|ii|1|2)|world war|civil war|soldiers?|army|navy|marines?|a\.?p\.?o\.?|v-?mail|camp)\b/i.test(t) && !/\b(first day|fdc|stamps?|book|magazine|greeting|birthday|get well)\b/i.test(t);

/** Reasonable scenes for a listing, best first. The builder takes the first
 *  one with a picture that suits the piece's size. */
export function chooseFamilies(l: Listing): { families: Family[] } | { families: []; reason: string } {
  const none = (reason: string) => ({ families: [] as [], reason });
  const t = l.title, one = l.pieces === 1, site = l.siteCategory;
  if (isPostcard(l)) {
    const no = NOT_ONE_CARD.exec(t);
    if (no) return none(`"${no[0]}" in the title: not a flat piece to display`);
    if (l.pieces >= 6) return { families: ["wall6"] };
    if (one) return { families: CHRISTMAS.test(t) ? ["mantel", "easel"] : ["easel"] };
    return none("a postcard lot needs six cards for the wall");
  }
  if (/greeting cards/i.test(site)) {
    const no = SHAPED.exec(t);
    if (no) return none(`"${no[0]}" in the title: not a flat card`);
    return one ? { families: CHRISTMAS.test(t) ? ["mantel", "mag"] : ["card", "mag"] } : none("a lot");
  }
  if (/photographs$/i.test(site) && !/\b(negatives?|slides?|stereo\s?views?|tintypes?|albums?|buttons?|books?|yearbooks?)\b/i.test(t)) {
    if (one) return { families: ["dresser", "ad"] };
    return l.pieces >= 6 ? { families: ["photowall"] } : none("a photo lot needs six photos for the wall");
  }
  if (/sheet music/i.test(site) && !/\b(song\s?books?|books?|folios?|methods?|collections?|hymnals?|readers?|favorites|choral|hits)\b/i.test(t)) return one ? { families: ["piano", "mag"] } : none("a lot");
  if (/magazines:magazines|publications:magazines|:newspapers/i.test(site) && !/\b(almanacs?|lot|bound|volumes?|clippings?)\b/i.test(t)) return one ? { families: ["mag"] } : none("a lot");
  if (one && WAR_LETTER(t) && /paper|covers|postal history|militaria|correspondence/i.test(site)) return { families: ["shadow"] };

  const no = NOT_FLAT.exec(t);
  if (no) return none(`"${no[0]}" in the title: not a flat piece to display`);
  if (one && l.storeCategories.some((c) => AD_SHELVES.test(c))) {
    const setting: Family | null = GARAGE.test(t) || l.storeCategories.some((c) => /^automotive/i.test(c)) ? "garage" : MOVIE_BAR.test(t) ? "bar" : KITCHEN.test(t) ? "kitchen" : null;
    return { families: setting ? [setting, "ad"] : ["ad"] };
  }
  if (one && (/maps & atlases|:maps\b/i.test(site) || (l.storeCategories.some((c) => /alabama/i.test(c)) && /paper:ephemera|historical memorabilia/i.test(site) && !/\b(receipts?|bills?|statements?|invoices?|orders?|tickets?|clippings?)\b/i.test(t)))) return { families: ["study", "ad"] };
  return none(l.pieces > 1 ? "a lot" : "no scene for this kind of piece yet");
}

type Size = { widthIn: number; heightIn: number };

/** A mat looks right at about this width; frames are chosen to come closest. */
const MAT_IN = 1.5;

/** The picture in the family that suits the piece(s); null if none is big enough. */
export function pickScene(scenes: Scene[], family: string, pieces: Size[]): Scene | null {
  const fits = (s: Scene) =>
    pieces.length >= s.slots.length &&
    s.slots.every((slot, i) => pieces[i].widthIn <= slot.max[0] + 0.02 && pieces[i].heightIn <= slot.max[1] + 0.02);
  const tallCards = pieces.filter((p) => p.heightIn > p.widthIn).length > pieces.length / 2;
  const score = (s: Scene) => {
    const o = s.slots[0].opening;
    if (s.slots.length === 1 && o) {
      const mx = (o[0] - pieces[0].widthIn) / 2, my = (o[1] - pieces[0].heightIn) / 2;
      return Math.abs(mx - MAT_IN) + Math.abs(my - MAT_IN) + o[0] * o[1] * 0.0001;
    }
    // Frames shaped like the cards fit only when all six lie the same way.
    // Square ones take a mix.
    return (o && o[0] === o[1] ? 2 : 0) + ((s.shape === "tall") === tallCards ? 0 : 1);
  };
  const plates = PLATES[family as Family] ?? family;
  return scenes.filter((s) => s.family === plates && fits(s)).sort((a, b) => score(a) - score(b))[0] ?? null;
}

/** Widest mat a setting may leave before the plain frame, with more sizes, is better. */
const LOOSE_MAT = 2.4;

/** The first family with a picture that suits, and that picture. */
export function pickFrom(scenes: Scene[], families: Family[], pieces: Size[]): { family: Family; scene: Scene } | null {
  let loose: { family: Family; scene: Scene } | null = null;
  for (const family of families) {
    const scene = pickScene(scenes, family, pieces);
    if (!scene) continue;
    const o = scene.slots.length === 1 ? scene.slots[0].opening : undefined;
    if (!o || Math.max(o[0] - pieces[0].widthIn, o[1] - pieces[0].heightIn) / 2 <= LOOSE_MAT) return { family, scene };
    loose = loose ?? { family, scene };
  }
  const last = families[families.length - 1];
  const plain = loose && last !== loose.family ? pickScene(scenes, last, pieces) : null;
  return plain ? { family: last, scene: plain } : loose;
}
