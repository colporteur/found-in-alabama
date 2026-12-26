// Older postcards: listed before FIA kept the scans, so all there is is the
// marketplace copy of the photo, padded with white to a 1600 px square.
//
// Two kinds of picture come out of the padding:
//   sheet   the document scanner's whole 150 × 100 mm sheet. The card is
//           found on it and measured, exactly like a new scan.
//   crop    just the card. It has no scale, so the size comes from what the
//           listing says, else from its shape: a standard or a continental
//           postcard (Todd, Dec 25: infer both).
// The photo has the last word over the listing's text, which often says
// "continental" about a standard card. Whatever doesn't add up is held.
import sharp from "sharp";
import { findPiece } from "./find-piece";
import { openScan } from "./size";
import type { Held, PieceSpec } from "./types";

const FORMATS = {
  /** 5½ × 3½ in */
  standard: { area: 5.5 * 3.5, long: 5.5, short: 3.5 },
  /** 148 × 105 mm; the American 6 × 4 has the same area. */
  continental: { area: 5.83 * 4.13, long: 5.83, short: 4.13 },
} as const;

/** Plain text from a listing description (HTML, often escaped twice). */
export function plainText(html: string | null | undefined): string {
  return String(html ?? "")
    .replace(/&amp;/g, "&").replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/<[^>]+>/g, " ")
    .replace(/&(quot|#34|ldquo|rdquo|Prime|#8243);/g, '"').replace(/&(times|#215);/g, "×").replace(/&(nbsp|#160);/g, " ")
    .replace(/\s+/g, " ");
}

/** Sizes a listing gives, in inches, long side first: "4.1 x 5.9 inches", "10.5 x 14.8 cm". */
export function statedSizes(text: string): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  const n = "(\\d{1,2}(?:\\.\\d+)?)(?:[\\s-](\\d)\\/(\\d))?";
  const re = new RegExp(`(?<![\\d./])${n}\\s*(?:"|”|″|in\\b\\.?|inch(?:es)?|cm)?\\s*(?:x|×|by)\\s*${n}\\s*("|”|″|in\\b|inch|cm|mm)?`, "gi");
  for (const m of text.matchAll(re)) {
    const unit = (m[7] ?? "").toLowerCase();
    const v = (w: string, a?: string, b?: string) => Number(w) + (a && b ? Number(a) / Number(b) : 0);
    let a = v(m[1], m[2], m[3]), b = v(m[4], m[5], m[6]);
    if (unit === "cm") (a /= 2.54), (b /= 2.54);
    if (unit === "mm") continue;
    // No unit: only believable as a card ("3.5×5.5"), not "4x4" or a film size.
    if (!unit && !(a !== b && (a % 1 !== 0 || b % 1 !== 0))) continue;
    if (Math.min(a, b) >= 2 && Math.max(a, b) <= 16) out.push([Math.max(a, b), Math.min(a, b)]);
  }
  return out;
}

/** The text says it isn't an ordinary card. ("Panoramic" is left out: a
 *  really long card fails on its shape, and most only have a wide view.) */
const ODD_SIZE = /\b(over-?sized?|jumbo|giant|super[- ]?size|large[- ]format|mini(ature)?)\b[^.;•]{0,30}\b(post\s?card|card|format|size)\b|\b(format|size)\s*:\s*(over-?sized?|jumbo|giant|large|mini)/i;
const NOT_A_CARD = /\b(post\s?card|souvenir|mailer|view)\s+(folder|booklet|book|album)\b|\bfold-?outs?\b|\baccordion\b|\b(souvenir|postcard) mailer\b/i;

export type SizeBasis = "stated" | "standard" | "continental";

/** Pure: size of a tightly cropped card from its shape (long ÷ short) and the listing's text. */
export function sizeFromShape(shape: number, text: string): { ok: true; long: number; short: number; basis: SizeBasis } | Held {
  if (NOT_A_CARD.test(text)) return { ok: false, reason: "a folder or booklet, not a single card" };
  const sizes = statedSizes(text);
  const near = (s: [number, number]) => Math.abs(Math.log(s[0] / s[1] / shape));
  const best = [...sizes].sort((a, b) => near(a) - near(b))[0];
  if (best && near(best) < 0.045) return { ok: true, long: best[0], short: best[1], basis: isStandard(best) ? "standard" : "stated" };
  if (best && !isStandard(best)) return { ok: false, reason: "the size in the listing doesn't match the shape of the photo" };
  if (ODD_SIZE.test(text)) return { ok: false, reason: "the listing calls it an unusual size but doesn't give one" };
  // Between the two shapes (about 6 × 4) the word decides.
  const word = /\bcontinental[- ](size|postcard|card|format)|\b(type|format|size)\s*:\s*continental|\bA6\b/i.test(text);
  const kind = shape >= 1.535 && shape <= 1.64 ? "standard" : shape >= 1.37 && shape < 1.505 ? "continental" : shape >= 1.505 && shape < 1.535 ? (word ? "continental" : "standard") : null;
  if (!kind) return { ok: false, reason: "not the shape of a standard or continental postcard" };
  const short = Math.sqrt(FORMATS[kind].area / shape);
  return { ok: true, long: short * shape, short, basis: kind };
}

const isStandard = ([a, b]: [number, number]) => Math.abs(a - 5.5) < 0.15 && Math.abs(b - 3.5) < 0.15;

export type OlderPiece = { ok: true; basis: "scan" | SizeBasis } & PieceSpec;

export async function measureOlder(buf: Buffer, title: string, description: string | null): Promise<OlderPiece | Held> {
  const held = (reason: string): Held => ({ ok: false, reason });
  const text = `${plainText(title)} . ${plainText(description)}`;
  const { data, info } = await openScan(buf).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: W, height: H, channels: C } = info;
  if (Math.min(W, H) < 700) return held("the photo is too small");
  if (Math.abs(W - H) > W * 0.01) return held("the photo isn't one of the padded squares");

  // Take the white padding off the two sides that have it.
  const padded = (line: number, rows: boolean, level = 251, share = 0.985) => {
    let white = 0;
    const len = rows ? W : H;
    for (let i = 0; i < len; i += 2) {
      const o = (rows ? line * W + i : i * W + line) * C;
      if (data[o] >= level && data[o + 1] >= level && data[o + 2] >= level) white++;
    }
    return white >= (len / 2) * share;
  };
  const trim = (rows: boolean): [number, number] => {
    const n = rows ? H : W;
    let a = 0, b = n - 1;
    while (a < n / 2 && padded(a, rows)) a++;
    while (b > n / 2 && padded(b, rows)) b--;
    return [a, b + 1];
  };
  const [y0, y1] = trim(true), [x0, x1] = trim(false);
  const wide = y1 - y0 < x1 - x0;
  /** Backing goes on well past the padding's edge. */
  const onSheet = () => padded(p0 + 16, wide, 226, 0.9) && padded(p1 - 17, wide, 226, 0.9);
  // The padding is only ever on one pair of sides, centered.
  const full = wide ? H : W;
  let [p0, p1] = wide ? [y0, y1] : [x0, x1];
  if (Math.abs(full / (p1 - p0) - 1.5) >= 0.02 || !onSheet()) {
    // A crop: step over the smudge JPEG leaves between the padding and the card.
    for (let i = 0; i < 14 && padded(p0, wide, 240, 0.9); i++) p0++;
    for (let i = 0; i < 14 && padded(p1 - 1, wide, 240, 0.9); i++) p1--;
  }
  if (p1 - p0 > full * 0.9) return held("the photo has no white padding, so it isn't a flat scan");
  if (Math.abs(p0 - (full - p1)) > full * 0.05) return held("the photo's white border is uneven");
  const X = wide ? 0 : p0, Y = wide ? p0 : 0, w = wide ? W : p1 - p0, h = wide ? p1 - p0 : H;
  const long = Math.max(w, h), short = Math.min(w, h), shape = long / short;

  // The scanner's own sheet: 3:2, with gray-white backing along its rim.
  let rim = 0, light = 0, dark = 0;
  const at = (x: number, y: number) => ((Y + y) * W + X + x) * C;
  const look = (x: number, y: number) => {
    const o = at(x, y), hi = Math.max(data[o], data[o + 1], data[o + 2]), lo = Math.min(data[o], data[o + 1], data[o + 2]);
    rim++;
    if (lo > 226 && hi - lo < 14) light++;
    else if (hi < 78 && hi - lo < 22) dark++;
  };
  const e = 6;
  const sideShare: Array<{ light: number; dark: number }> = [];
  const side = (f: (i: number) => void, n: number) => {
    rim = light = dark = 0;
    for (let i = e; i < n - e; i += 2) f(i);
    sideShare.push({ light: light / rim, dark: dark / rim });
  };
  side((i) => look(i, e), w); side((i) => look(i, h - 1 - e), w); side((i) => look(e, i), h); side((i) => look(w - 1 - e, i), h);
  const lightSides = sideShare.filter((s) => s.light > 0.9).length;
  if (Math.abs(shape - 1.5) < 0.02 && lightSides >= 2) {
    const ppi = long / (150 / 25.4);
    const k = 200 / ppi;
    const small = await sharp(data, { raw: { width: W, height: H, channels: C } }).extract({ left: X, top: Y, width: w, height: h })
      .resize(Math.round(w * k), Math.round(h * k), { fit: "fill" }).raw().toBuffer({ resolveWithObject: true });
    const f = findPiece({ data: small.data, width: small.info.width, height: small.info.height, channels: small.info.channels }, 200);
    if (!f.ok) return f;
    const wi = f.w / 200, hi = f.h / 200, L = Math.max(wi, hi), S = Math.min(wi, hi);
    if (L < 4.9 || L > 5.92 || S < 3 || S > 3.95) return held(`measured ${L.toFixed(1)} × ${S.toFixed(1)} in, which isn't a postcard size`);
    if (NOT_A_CARD.test(text)) return held("a folder or booklet, not a single card");
    return { ok: true, basis: "scan", cx: X + f.cx / k, cy: Y + f.cy / k, w: f.w / k, h: f.h / k, angle: f.angle, widthIn: wi, heightIn: hi, radiusIn: f.radius / 200, sizeFrom: "scan" };
  }
  // A white border looks the same as backing; at a postcard's own shape it's a border.
  if (lightSides >= 2 && (shape < 1.535 || shape > 1.64)) return held("scanner backing shows around the card, but it isn't a known sheet");

  // A strip of dark scanner bed left along an edge: flat black, then the card.
  // Straight dark art (a night view) has texture or no such step.
  const strip = (f: (d: number, i: number) => number, n: number) => {
    let bed = 0, step = 0, m = 0, sum = 0, sq = 0;
    for (let i = Math.round(n * 0.05); i < n * 0.95; i += 3) {
      const l = (d: number) => { const o = f(d, i); return (data[o] + data[o + 1] + data[o + 2]) / 3; };
      m++;
      sum += l(2);
      sq += l(2) ** 2;
      if (l(2) < 72) {
        bed++;
        let hi = 0;
        for (let d = 4; d < short * 0.05; d += 2) hi = Math.max(hi, l(d) - l(2));
        if (hi > 55) step++;
      }
    }
    return bed / m > 0.85 && step / m > 0.55 && sq / m - (sum / m) ** 2 < 16 ** 2;
  };
  if (strip((d, i) => at(i, d), w) || strip((d, i) => at(i, h - 1 - d), w) || strip((d, i) => at(d, i), h) || strip((d, i) => at(w - 1 - d, i), h))
    return held("dark scanner bed shows along an edge of the photo");

  const s = sizeFromShape(shape, text);
  if (!s.ok) return s;
  const cut = 3; // the soft rim left by the padding
  const [wi, hi] = w >= h ? [s.long, s.short] : [s.short, s.long];
  return { ok: true, basis: s.basis, cx: X + w / 2, cy: Y + h / 2, w: w - 2 * cut, h: h - 2 * cut, angle: 0, widthIn: wi, heightIn: hi, radiusIn: 0, sizeFrom: s.basis };
}
