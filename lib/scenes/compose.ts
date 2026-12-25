// Puts real scans into an empty scene. Plain image math, no AI.
//
// What happens to the piece: it is resized and laid into the scene's
// perspective. Its colors are never touched: no relighting, retouching,
// sharpening or tint. Shadows and the mat's cut edge are drawn on the scene
// around it.
import sharp, { type OverlayOptions } from "sharp";
import { apply, homography, pixelsPerInch, rectCorners, type Mat3 } from "./geometry";
import { openScan } from "./size";
import type { PieceSpec, Pt, Scene } from "./types";

export type Piece = PieceSpec & { scan: Buffer };
export type Plate = { scene: Scene; image: Buffer; front: Buffer | null };

const JPEG = { quality: 88, mozjpeg: true, chromaSubsampling: "4:4:4" } as const;

/** The piece's rectangle on the plane, in inches: [x, y, w, h]. */
export function placeInSlot(slot: Scene["slots"][number], p: { widthIn: number; heightIn: number }): [number, number, number, number] {
  const [x, y] = slot.at;
  return [x - p.widthIn / 2, slot.anchor === "bottom" ? y - p.heightIn : y - p.heightIn / 2, p.widthIn, p.heightIn];
}

const poly = (pts: Pt[]) => pts.map((p) => p.map((n) => n.toFixed(2)).join(",")).join(" ");
const svg = (w: number, h: number, body: string) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${body}</svg>`);

async function blurred(size: Pt, pts: Pt[], blurPx: number, opacity: number): Promise<OverlayOptions> {
  const pad = Math.ceil(blurPx * 3) + 2;
  const x0 = Math.max(0, Math.floor(Math.min(...pts.map((p) => p[0])) - pad)), y0 = Math.max(0, Math.floor(Math.min(...pts.map((p) => p[1])) - pad));
  const x1 = Math.min(size[0], Math.ceil(Math.max(...pts.map((p) => p[0])) + pad)), y1 = Math.min(size[1], Math.ceil(Math.max(...pts.map((p) => p[1])) + pad));
  const body = `<polygon points="${poly(pts.map(([x, y]) => [x - x0, y - y0]))}" fill="#120d08" fill-opacity="${opacity}"/>`;
  return { input: await sharp(svg(x1 - x0, y1 - y0, body)).blur(Math.max(0.4, blurPx)).png().toBuffer(), left: x0, top: y0 };
}

/** Catmull-Rom weights for the four samples around t. */
function cubic(t: number, w: Float64Array) {
  const t2 = t * t, t3 = t2 * t;
  w[0] = -0.5 * t3 + t2 - 0.5 * t; w[1] = 1.5 * t3 - 2.5 * t2 + 1; w[2] = -1.5 * t3 + 2 * t2 + 0.5 * t; w[3] = 0.5 * t3 - 0.5 * t2;
}

/** The scan, laid into the scene's perspective, as a transparent layer. */
async function warp(p: Piece, H: Mat3, rect: [number, number, number, number], overlap: number, size: Pt): Promise<OverlayOptions> {
  const [rx, ry, rw, rh] = rect;
  const corners = rectCorners(rw, rh).map(([x, y]) => apply(H, [rx + x, ry + y])) as [Pt, Pt, Pt, Pt];
  const x0 = Math.max(0, Math.floor(Math.min(...corners.map((c) => c[0])))), y0 = Math.max(0, Math.floor(Math.min(...corners.map((c) => c[1]))));
  const x1 = Math.min(size[0], Math.ceil(Math.max(...corners.map((c) => c[0])))), y1 = Math.min(size[1], Math.ceil(Math.max(...corners.map((c) => c[1]))));
  const W = x1 - x0, h = y1 - y0;

  // Shrink the scan to about the size it will be shown at first (Lanczos), so
  // fine print stays clean, then sample that smoothly.
  const shown = pixelsPerInch(H, [rx + rw / 2, ry + rh / 2]), scanPpi = p.w / p.widthIn;
  const full = await openScan(p.scan).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const k = Math.min(1, (shown * 1.2) / scanPpi);
  const { data: src, info } = await sharp(full.data, { raw: { width: full.info.width, height: full.info.height, channels: full.info.channels } })
    .resize(Math.max(8, Math.round(full.info.width * k)), Math.max(8, Math.round(full.info.height * k)), { fit: "fill", kernel: "lanczos3" })
    .raw().toBuffer({ resolveWithObject: true });
  const sw = info.width, sh = info.height, C = info.channels, kx = sw / full.info.width, ky = sh / full.info.height;

  const inv = homography(corners, rectCorners(rw, rh)); // scene pixels → inches on the piece
  const cos = Math.cos(p.angle), sin = Math.sin(p.angle), px = p.w / p.widthIn, py = p.h / p.heightIn;
  const out = Buffer.alloc(W * h * 4);
  const wx = new Float64Array(4), wy = new Float64Array(4);
  const r = p.radiusIn;
  // Distance (inches) from a point of the piece to the edge of what shows.
  const inside = (u: number, v: number) => {
    let d = Math.min(u - overlap, v - overlap, rw - overlap - u, rh - overlap - v);
    if (r > 0) {
      const a = Math.min(u, rw - u), b = Math.min(v, rh - v);
      if (a < r && b < r) d = Math.min(d, r - Math.hypot(r - a, r - b));
    }
    return d;
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < W; x++) {
      const X = x + x0 + 0.5, Y = y + y0 + 0.5;
      const q = inv[6] * X + inv[7] * Y + 1;
      const u = (inv[0] * X + inv[1] * Y + inv[2]) / q, v = (inv[3] * X + inv[4] * Y + inv[5]) / q;
      const cover = Math.min(1, Math.max(0, inside(u, v) * shown + 0.5)); // soft edge, one pixel wide
      if (cover <= 0) continue;
      const a = (Math.min(rw, Math.max(0, u)) - rw / 2) * px, b = (Math.min(rh, Math.max(0, v)) - rh / 2) * py;
      const sx = (p.cx + a * cos - b * sin) * kx - 0.5, sy = (p.cy + a * sin + b * cos) * ky - 0.5;
      const ix = Math.floor(sx), iy = Math.floor(sy);
      cubic(sx - ix, wx); cubic(sy - iy, wy);
      const o = (y * W + x) * 4;
      for (let c = 0; c < 3; c++) {
        let sum = 0;
        for (let j = 0; j < 4; j++) {
          const row = Math.min(sh - 1, Math.max(0, iy + j - 1)) * sw;
          let t = 0;
          for (let i = 0; i < 4; i++) t += wx[i] * src[(row + Math.min(sw - 1, Math.max(0, ix + i - 1))) * C + c];
          sum += wy[j] * t;
        }
        out[o + c] = sum < 0 ? 0 : sum > 255 ? 255 : Math.round(sum);
      }
      out[o + 3] = Math.round(cover * 255);
    }
  }
  return { input: await sharp(out, { raw: { width: W, height: h, channels: 4 } }).png({ compressionLevel: 3 }).toBuffer(), left: x0, top: y0 };
}

/** The finished photo. Uses as many pieces as the scene has places. */
export async function composeScene({ scene, image, front }: Plate, pieces: Piece[]): Promise<{ jpeg: Buffer; width: number; height: number }> {
  if (pieces.length < scene.slots.length) throw new Error(`${scene.id} needs ${scene.slots.length} pieces`);
  const H = homography(rectCorners(...scene.plane.inches), scene.plane.corners);
  const layers: OverlayOptions[] = [];
  const mount = scene.mount;
  for (const [i, slot] of scene.slots.entries()) {
    const p = pieces[i], rect = placeInSlot(slot, p), [x, y, w, h] = rect;
    const at = (a: number, b: number) => apply(H, [a, b]);
    const ppi = pixelsPerInch(H, [x + w / 2, y + h / 2]);
    if (scene.cast) {
      const c = scene.cast, F = homography(rectCorners(...c.inches), c.corners);
      const q = (a: number, b: number) => apply(F, [a, b]);
      layers.push(await blurred(scene.size, [q(c.x - w / 2 + c.shift, c.from), q(c.x + w / 2 + c.shift, c.from), q(c.x + w / 2 + c.shift * 0.4, c.to), q(c.x - w / 2 + c.shift * 0.4, c.to)], c.blur * ppi * 0.5, c.opacity));
    }
    if (scene.shadow) {
      const s = scene.shadow;
      layers.push(await blurred(scene.size, [at(x + s.dx, y + s.dy), at(x + w + s.dx, y + s.dy), at(x + w + s.dx, y + h), at(x + s.dx, y + h)], s.blur * ppi, s.opacity));
    }
    if (mount.kind === "mat") {
      // The mat's 45° cut: a thin white edge, a touch darker on the sides
      // facing away from the window at the upper left.
      const o = mount.overlap, b = mount.bevel;
      const inn = [at(x + o, y + o), at(x + w - o, y + o), at(x + w - o, y + h - o), at(x + o, y + h - o)];
      const outer = [at(x + o - b, y + o - b), at(x + w - o + b, y + o - b), at(x + w - o + b, y + h - o + b), at(x + o - b, y + h - o + b)];
      const tone = ["#cbc6ba", "#fffefa", "#fffefa", "#d3cec2"]; // top, right, bottom, left
      const body = tone.map((t, k) => `<polygon points="${poly([outer[k], outer[(k + 1) % 4], inn[(k + 1) % 4], inn[k]])}" fill="${t}"/>`).join("") +
        `<polygon points="${poly(outer)}" fill="none" stroke="#8d8778" stroke-opacity=".35" stroke-width="1"/>`;
      layers.push({ input: svg(scene.size[0], scene.size[1], body), left: 0, top: 0 });
    }
    layers.push(await warp(p, H, rect, mount.kind === "mat" ? mount.overlap : 0, scene.size));
  }
  if (front) layers.push({ input: front, left: 0, top: 0 });
  const jpeg = await sharp(image).composite(layers).jpeg(JPEG).toBuffer();
  return { jpeg, width: scene.size[0], height: scene.size[1] };
}
