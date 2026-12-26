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

export const FAMILIES = [
  { key: "easel", name: "Postcard on an easel" },
  { key: "wall6", name: "Wall of six (postcard lots)" },
  { key: "ad", name: "Framed ad" },
] as const;
export type Family = (typeof FAMILIES)[number]["key"];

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

const RULES: Array<{ family: Family; when: (l: Listing) => boolean }> = [
  { family: "wall6", when: (l) => isPostcard(l) && l.pieces >= 6 },
  { family: "easel", when: (l) => isPostcard(l) && l.pieces === 1 },
  { family: "ad", when: (l) => l.pieces === 1 && l.storeCategories.some((c) => AD_SHELVES.test(c)) },
];

export function chooseFamily(l: Listing): { family: Family } | { family: null; reason: string } {
  const no = (isPostcard(l) ? NOT_ONE_CARD : NOT_FLAT).exec(l.title);
  if (no) return { family: null, reason: `"${no[0]}" in the title: not a flat piece to display` };
  const rule = RULES.find((r) => r.when(l));
  if (rule) return { family: rule.family };
  if (isPostcard(l) && l.pieces > 1) return { family: null, reason: "a postcard lot needs six cards for the wall" };
  return { family: null, reason: l.pieces > 1 ? "a lot" : "no scene for this kind of piece yet" };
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
  return scenes.filter((s) => s.family === family && fits(s)).sort((a, b) => score(a) - score(b))[0] ?? null;
}
