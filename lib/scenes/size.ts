// True size: which part of a scan is the piece, and how many inches it is.
// Never a guess. Without a trustworthy size there is no scene.
import sharp from "sharp";
import { findPiece } from "./find-piece";
import { cornersCut, trimToPiece } from "./trim";
import type { Held, PieceSpec } from "./types";

/** "9.3x12.2in" → [9.3, 12.2], in the order written. */
export function sizePair(s: unknown): [number, number] | null {
  const m = /(\d{1,2}(?:\.\d+)?)\s*(?:in|")?\s*[x×]\s*(\d{1,2}(?:\.\d+)?)/i.exec(String(s ?? ""));
  if (!m) return null;
  const a = Number(m[1]), b = Number(m[2]);
  return a > 0 && b > 0 ? [a, b] : null;
}

/** Fixed sheets with a known resolution: the document scanner's postcard
 *  setting, 150 × 100 mm at 600 dpi. Add a line here for another setting. */
export const KNOWN_SHEETS = [{ long: 3543, short: 2362, dpi: 600 }];

/** Real postcards; a found card outside this is a misread. */
export const POSTCARD = { long: [4.9, 6.15], short: [3.0, 4.4] } as const;

/** The flatbed's width in inches: a side this long usually runs off the glass. */
const BED = [11.55, 11.8] as const;

/** Read a scan the way every step here needs it: upright and in sRGB. */
export function openScan(buf: Buffer) {
  return sharp(buf, { failOn: "none" }).rotate().flatten({ background: "#ffffff" }).toColourspace("srgb");
}

export async function measurePiece(buf: Buffer, recorded: unknown, opts: { mat?: "ad" | "photo" } = {}): Promise<({ ok: true } & PieceSpec) | Held> {
  const meta = await sharp(buf, { failOn: "none" }).metadata();
  const turned = (meta.orientation ?? 1) >= 5;
  const W = (turned ? meta.height : meta.width) ?? 0, H = (turned ? meta.width : meta.height) ?? 0;
  if (!W || !H) return { ok: false, reason: "the scan couldn't be read" };

  // "16.5+x11.3" is Scanroom saying the piece runs past the edge of the scan.
  if (/\d\s*\+/.test(String(recorded ?? ""))) return { ok: false, reason: "the scan doesn't show the whole piece" };
  const size = sizePair(recorded);
  if (size) {
    // A tight Scanroom crop: the picture is the piece. A photo turned after
    // scanning leaves the numbers in the other order, so match by shape.
    const off = (a: number, b: number) => Math.abs(Math.log(W / H / (a / b)));
    const [w, h] = off(size[0], size[1]) <= off(size[1], size[0]) ? size : [size[1], size[0]];
    // Sizes are saved to a tenth of an inch, which matters on narrow pieces.
    const allowed = 0.025 + 0.06 / Math.min(w, h);
    if (off(w, h) > allowed) return { ok: false, reason: `the recorded size (${size.join(" × ")} in) doesn't match the shape of the scan` };
    // Take the scale from the area, so rounding on one side can't stretch it.
    // Scanroom scans at 300 dpi; use that exactly when the numbers say so.
    const raw = Math.sqrt((W * H) / (w * h));
    const ppi = Math.abs(raw - 300) < 12 ? 300 : raw;
    if (!opts.mat && [W / ppi, H / ppi].some((v) => v > BED[0] && v < BED[1])) return { ok: false, reason: "the piece is as wide as the scanner, so part of it may be cut off" };
    const k = Math.min(1, 150 / ppi);
    const { data, info } = await openScan(buf).resize(Math.round(W * k), Math.round(H * k), { fit: "fill" }).raw().toBuffer({ resolveWithObject: true });
    const t = trimToPiece({ data, width: info.width, height: info.height, channels: info.channels }, ppi * k);
    if (t.ok) return { ok: true, cx: t.cx / k, cy: t.cy / k, w: t.w / k, h: t.h / k, angle: t.angle, widthIn: t.w / k / ppi, heightIn: t.h / k / ppi, radiusIn: 0, sizeFrom: "recorded" };
    // A mat covers the edge anyway. Anything standing in the open must be clean.
    if (!opts.mat || (opts.mat === "photo" && cornersCut({ data, width: info.width, height: info.height, channels: info.channels }, ppi * k))) return t;
    return { ok: true, cx: W / 2, cy: H / 2, w: W, h: H, angle: 0, widthIn: W / ppi, heightIn: H / ppi, radiusIn: 0, sizeFrom: "recorded" };
  }

  const sheet = KNOWN_SHEETS.find((s) => Math.abs(Math.max(W, H) - s.long) <= 2 && Math.abs(Math.min(W, H) - s.short) <= 2);
  if (!sheet) return { ok: false, reason: "no recorded size, and the scan isn't from a setting with a known scale" };
  const k = 1 / 3; // 200 px per inch is plenty for finding edges
  const { data, info } = await openScan(buf).resize(Math.round(W * k), Math.round(H * k), { fit: "fill" }).raw().toBuffer({ resolveWithObject: true });
  const ppi = sheet.dpi * k;
  const f = findPiece({ data, width: info.width, height: info.height, channels: info.channels }, ppi);
  if (!f.ok) return f;
  const widthIn = f.w / ppi, heightIn = f.h / ppi;
  const long = Math.max(widthIn, heightIn), short = Math.min(widthIn, heightIn);
  if (long < POSTCARD.long[0] || long > POSTCARD.long[1] || short < POSTCARD.short[0] || short > POSTCARD.short[1])
    return { ok: false, reason: `measured ${long.toFixed(1)} × ${short.toFixed(1)} in, which isn't a postcard size` };
  return { ok: true, cx: f.cx / k, cy: f.cy / k, w: f.w / k, h: f.h / k, angle: f.angle, widthIn, heightIn, radiusIn: f.radius / ppi, sizeFrom: "scan" };
}
