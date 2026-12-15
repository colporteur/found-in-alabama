// Blackout lines on a draft photo: the geometry and the pixels, no database
// or storage (lib/listings/photos.ts does those). Lines arrive as fractions
// of the photo AS TODD SEES IT on the draft page (after any ↺ / ↻), so the
// browser never has to know the stored photo's size.

import sharp from "sharp";

/** x and y are 0–1 of the photo's width and height; t (thickness) is a
 *  fraction of its longer side. */
export type BlackoutLine = { x1: number; y1: number; x2: number; y2: number; t: number };

export const MAX_LINES = 200;

/** Checks what the browser sent. Throws rather than dropping a line: a
 *  blackout that silently doesn't happen is the one failure that matters. */
export function cleanLines(raw: unknown): BlackoutLine[] {
  if (!Array.isArray(raw) || !raw.length) throw new Error("Draw at least one line first.");
  if (raw.length > MAX_LINES) throw new Error(`That's more than ${MAX_LINES} lines on one photo.`);
  return raw.map((r) => {
    const l = (r ?? {}) as Record<string, unknown>;
    const n = (k: string) => {
      if (typeof l[k] !== "number" || !Number.isFinite(l[k])) throw new Error("A line didn't come through right. Nothing was changed.");
      return l[k] as number;
    };
    const unit = (v: number) => Math.min(1, Math.max(0, v));
    const t = n("t");
    if (!(t > 0)) throw new Error("A line had no thickness. Nothing was changed.");
    return { x1: unit(n("x1")), y1: unit(n("y1")), x2: unit(n("x2")), y2: unit(n("y2")), t: Math.min(0.5, t) };
  });
}

/** A line drawn on a photo turned `rotation`° clockwise, as it sits on the
 *  same photo before the turn. */
export function unturnLine(l: BlackoutLine, rotation: number): BlackoutLine {
  const p = (u: number, v: number): [number, number] =>
    rotation === 90 ? [v, 1 - u] : rotation === 180 ? [1 - u, 1 - v] : rotation === 270 ? [1 - v, u] : [u, v];
  const [x1, y1] = p(l.x1, l.y1);
  const [x2, y2] = p(l.x2, l.y2);
  return { x1, y1, x2, y2, t: l.t };
}

/** Burn the lines into a photo. `base` is the photo before any turn; the
 *  lines are as drawn on it turned by `rotation`. Returns the blacked-out
 *  photo unturned, and turned when there is a turn. */
export async function burnLines(
  base: Buffer,
  lines: BlackoutLine[],
  rotation: number
): Promise<{ plain: Buffer; turned: Buffer | null }> {
  // The camera's own orientation first: the browser showed it applied.
  const upright = await sharp(base, { failOn: "none" }).rotate().flatten({ background: "#ffffff" }).toColourspace("srgb").png({ compressionLevel: 1 }).toBuffer({ resolveWithObject: true });
  const W = upright.info.width;
  const H = upright.info.height;
  const parts: sharp.OverlayOptions[] = [];
  for (const raw of lines) {
    const l = unturnLine(raw, rotation);
    const t = Math.max(2, l.t * Math.max(W, H));
    const [x1, y1, x2, y2] = [l.x1 * W, l.y1 * H, l.x2 * W, l.y2 * H];
    // Only the patch the line covers, so a big scan stays cheap.
    const left = Math.max(0, Math.floor(Math.min(x1, x2) - t / 2 - 1));
    const top = Math.max(0, Math.floor(Math.min(y1, y2) - t / 2 - 1));
    const right = Math.min(W, Math.ceil(Math.max(x1, x2) + t / 2 + 1));
    const bottom = Math.min(H, Math.ceil(Math.max(y1, y2) + t / 2 + 1));
    const w = right - left;
    const h = bottom - top;
    if (w < 1 || h < 1) continue;
    // A path with a tiny tail, so one spot clicked twice still makes a dot.
    const d = `M${(x1 - left).toFixed(2)} ${(y1 - top).toFixed(2)}L${(x2 - left + 0.01).toFixed(2)} ${(y2 - top).toFixed(2)}`;
    parts.push({
      input: Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><path d="${d}" stroke="#000000" stroke-width="${t.toFixed(2)}" stroke-linecap="round" fill="none"/></svg>`
      ),
      left,
      top,
    });
  }
  // Lossless until the end, so the turned copy isn't compressed twice.
  const burnt = await sharp(upright.data).composite(parts).png({ compressionLevel: 1 }).toBuffer();
  const plain = await sharp(burnt).jpeg({ quality: 92 }).toBuffer();
  const turned = rotation ? await sharp(burnt).rotate(rotation).jpeg({ quality: 92 }).toBuffer() : null;
  return { plain, turned };
}

/** When FIA's cover or a blackout was made, from its storage address
 *  (".../cover/<time36>-…", ".../blackout/<time36>-…"); null if neither. */
export function madeAt(url: string | null | undefined, folder: "cover" | "blackout"): number | null {
  const m = new RegExp(`/${folder}/([0-9a-z]{8})-`).exec(url ?? "");
  return m ? parseInt(m[1], 36) : null;
}

export type CoverCheckPhoto = { role: string | null; url: string; blackoutUrl: string | null };

/** True when a photo was blacked out (or put back) after the draft's cover
 *  collage was made, so the cover may still show what was covered. */
export function coverOutOfDate(photos: CoverCheckPhoto[]): boolean {
  const cover = photos.find((p) => p.role === "cover" && /\/cover\//.test(p.url));
  if (!cover) return false;
  const coverAt = Math.max(madeAt(cover.url, "cover") ?? 0, madeAt(cover.blackoutUrl, "blackout") ?? 0);
  return photos.some((p) => p !== cover && (madeAt(p.blackoutUrl, "blackout") ?? 0) > coverAt);
}
