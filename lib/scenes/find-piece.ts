// Finds the card inside a document-scanner sheet, and so its true size.
//
// The document scanner saves every postcard on one fixed sheet, 150 × 100 mm
// at 600 dpi (3543 × 2362), with near-white backing around the card, often a
// degree or two crooked and pushed against one edge. Scanroom crops are
// already tight and don't come through here.
//
// Each side is looked for along many lines from the edge of the sheet inward;
// the lines have to agree on one straight edge, the four sides on one
// rectangle, and the rectangle on a plausible size. Anything less is "held":
// no scene is made, rather than one with the wrong size.
import type { Held } from "./types";

export type Raw = { data: Uint8Array | Buffer; width: number; height: number; channels: number };
export type Found = { ok: true; cx: number; cy: number; w: number; h: number; angle: number; radius: number };

const median = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];

/** The backing color: the median of the light, colorless pixels near the rim. */
function backing(img: Raw): [number, number, number] | null {
  const { data, width: W, height: H, channels: C } = img;
  const band = Math.round(Math.min(W, H) * 0.12);
  const r: number[] = [], g: number[] = [], b: number[] = [];
  for (let y = 0; y < H; y += 3)
    for (let x = 0; x < W; x += 3) {
      if (x > band && x < W - band && y > band && y < H - band) continue;
      const i = (y * W + x) * C, R = data[i], G = data[i + 1], B = data[i + 2];
      if (Math.min(R, G, B) > 228 && Math.max(R, G, B) - Math.min(R, G, B) < 14) r.push(R), g.push(G), b.push(B);
    }
  return r.length < 60 ? null : [median(r), median(g), median(b)];
}

type Side = "left" | "right" | "top" | "bottom";
type Line = { clipped: boolean; slope: number; at: number; share: number };

/** One side as a line: position across = at + slope × (along − middle). */
function sideLine(img: Raw, side: Side, bg: [number, number, number], ppi: number): Line | null {
  const { data, width: W, height: H, channels: C } = img;
  const vertical = side === "left" || side === "right";
  const across = vertical ? W : H, along = vertical ? H : W;
  const px = (s: number, d: number, k: number) => {
    const p = side === "right" || side === "bottom" ? across - 1 - d : d;
    return data[((vertical ? s : p) * W + (vertical ? p : s)) * C + k];
  };
  const reach = Math.round(across * 0.3), look = Math.round(0.13 * ppi), step = Math.max(2, Math.round(ppi / 60));
  const pts: Array<[number, number]> = [];
  let rows = 0, atRim = 0;
  for (let s = Math.round(along * 0.1); s < along * 0.9; s += step) {
    rows++;
    // Smooth three neighboring lines together; paper grain is noisy.
    const c = (d: number, k: number) => (px(s - 1, d, k) + px(s, d, k) + px(s + 1, d, k)) / 3;
    const off = (d: number) => {
      const dr = c(d, 0) - bg[0], dg = c(d, 1) - bg[1], db = c(d, 2) - bg[2];
      // The sheet has a strip of plain white beside the gray-white backing.
      const spread = Math.max(dr, dg, db) - Math.min(dr, dg, db);
      if (dr + dg + db > 0 && spread < 14 && Math.min(c(d, 0), c(d, 1), c(d, 2)) > 243) return 0;
      const lum = Math.abs(dr + dg + db) / 3;
      return Math.max(lum, spread * 1.2);
    };
    let a = -1;
    for (let d = 0, run = 0; d < reach; d++) {
      run = off(d) > 9 ? run + 1 : 0;
      if (run >= 5) { a = d - 4; break; }
    }
    if (a < 0) continue;
    if (a <= 1) { atRim++; continue; }
    // The edge is the first strong color step after the backing ends…
    const lum = (d: number) => (c(d, 0) + c(d, 1) + c(d, 2)) / 3;
    const jump = (d: number) => Math.hypot(c(d + 1, 0) - c(d - 1, 0), c(d + 1, 1) - c(d - 1, 1), c(d + 1, 2) - c(d - 1, 2));
    const from = Math.max(1, a - 3), to = Math.min(across - 3, a + look);
    let top = 0;
    for (let d = from; d < to; d++) top = Math.max(top, jump(d));
    let e = from;
    while (e < to && jump(e) < top * 0.7) e++;
    while (e + 1 < to && jump(e + 1) > jump(e)) e++;
    // …unless that step goes down into the card's own shadow line, with the
    // paler card right behind it.
    let low = e;
    for (let d = e; d < Math.min(to, e + 0.05 * ppi); d++) if (lum(d) < lum(low)) low = d;
    for (let d = low; d < Math.min(to, low + 0.045 * ppi); d++)
      if (lum(d) > lum(low) + 45) { e = d; break; }
    pts.push([s, side === "right" || side === "bottom" ? across - 1 - e : e]);
  }
  if (atRim > rows * 0.25) return { clipped: true, slope: 0, at: side === "right" || side === "bottom" ? across - 1 : 0, share: 0 };
  if (pts.length < rows * 0.35) return null;
  // The straight line most of the rows agree on.
  const tol = Math.max(1.2, 0.0085 * ppi), mid = along / 2;
  let best: { n: number; k: number; b: number } = { n: 0, k: 0, b: 0 };
  for (let i = 0; i < pts.length; i += 2)
    for (let j = i + Math.floor(pts.length / 4); j < pts.length; j += 3) {
      const k = (pts[j][1] - pts[i][1]) / (pts[j][0] - pts[i][0]);
      if (Math.abs(k) > 0.09) continue;
      const b = pts[i][1] - k * (pts[i][0] - mid);
      let n = 0;
      for (const [s, p] of pts) if (Math.abs(p - b - k * (s - mid)) <= tol) n++;
      if (n > best.n) best = { n, k, b };
    }
  if (best.n < rows * 0.4) return null;
  const inl = pts.filter(([s, p]) => Math.abs(p - best.b - best.k * (s - mid)) <= tol);
  const ms = inl.reduce((t, q) => t + q[0], 0) / inl.length, mp = inl.reduce((t, q) => t + q[1], 0) / inl.length;
  const k = inl.reduce((t, q) => t + (q[0] - ms) * (q[1] - mp), 0) / inl.reduce((t, q) => t + (q[0] - ms) ** 2, 0);
  return { clipped: false, slope: k, at: mp + k * (mid - ms), share: best.n / rows };
}

/** Find the one card on a near-white sheet. `ppi` is the image's own scale. */
export function findPiece(img: Raw, ppi: number): Found | Held {
  const held = (reason: string): Held => ({ ok: false, reason });
  const bg = backing(img);
  if (!bg) return held("no white backing around the card in the scan");
  const { width: W, height: H } = img;
  const L = sideLine(img, "left", bg, ppi), R = sideLine(img, "right", bg, ppi);
  const T = sideLine(img, "top", bg, ppi), B = sideLine(img, "bottom", bg, ppi);
  if (!L || !R || !T || !B) return held("the card's edges aren't clear in the scan");
  if ([L, R, T, B].filter((s) => s.clipped).length > 1) return held("the card runs off the scan on more than one side");

  // One tilt for the whole card; the sides must agree on it.
  const tilts = [
    ...(T.clipped ? [] : [{ a: Math.atan(T.slope), n: T.share * W }]),
    ...(B.clipped ? [] : [{ a: Math.atan(B.slope), n: B.share * W }]),
    ...(L.clipped ? [] : [{ a: -Math.atan(L.slope), n: L.share * H }]),
    ...(R.clipped ? [] : [{ a: -Math.atan(R.slope), n: R.share * H }]),
  ];
  const angle = tilts.reduce((t, x) => t + x.a * x.n, 0) / tilts.reduce((t, x) => t + x.n, 0);
  if (tilts.some((x) => Math.abs(x.a - angle) > 0.012)) return held("the card's edges don't make a clean rectangle");

  // Turn everything about the middle of the sheet by that tilt.
  const cos = Math.cos(angle), sin = Math.sin(angle), mx = W / 2, my = H / 2;
  const u = (x: number, y: number) => (x - mx) * cos + (y - my) * sin;
  const v = (x: number, y: number) => -(x - mx) * sin + (y - my) * cos;
  let u0 = u(L.at, my), u1 = u(R.at, my), v0 = v(mx, T.at), v1 = v(mx, B.at);
  const back = (a: number, b: number): [number, number] => [mx + a * cos - b * sin, my + a * sin + b * cos];
  // A side against the sheet's edge: stop where the whole side is on the sheet.
  for (let i = 0; i < 400; i++) {
    const c = [back(u0, v0), back(u1, v0), back(u1, v1), back(u0, v1)];
    const out = (p: [number, number]) => p[0] < 0 || p[1] < 0 || p[0] > W - 1 || p[1] > H - 1;
    if (L.clipped && (out(c[0]) || out(c[3]))) u0 += 0.5;
    else if (R.clipped && (out(c[1]) || out(c[2]))) u1 -= 0.5;
    else if (T.clipped && (out(c[0]) || out(c[1]))) v0 += 0.5;
    else if (B.clipped && (out(c[2]) || out(c[3]))) v1 -= 0.5;
    else break;
  }
  const inset = 0.007 * ppi; // the soft half-pixel rim
  u0 += inset; u1 -= inset; v0 += inset; v1 -= inset;

  // Rounded corners: how far in from each corner the card starts.
  const isBacking = (x: number, y: number) => {
    const xi = Math.round(x), yi = Math.round(y);
    if (xi < 0 || yi < 0 || xi >= W || yi >= H) return true;
    const i = (yi * W + xi) * img.channels, p = [img.data[i], img.data[i + 1], img.data[i + 2]];
    const d = p.map((q, k) => q - bg[k]);
    // Backing or its gray shadow: colorless and not dark.
    return Math.max(...d) - Math.min(...d) < 12 && p[1] > 150;
  };
  const radii = ([[u0, v0, 1, 1], [u1, v0, -1, 1], [u1, v1, -1, -1], [u0, v1, 1, -1]] as const).map(([a, b, sa, sb]) => {
    let t = 0;
    while (t < 0.35 * ppi && isBacking(...back(a + sa * t, b + sb * t))) t += 0.5;
    return t / (1 - Math.SQRT1_2);
  });
  const mid = median(radii);
  const round = mid > 0.12 * ppi && mid < 0.6 * ppi && radii.filter((r) => Math.abs(r - mid) < mid * 0.35).length >= 3;

  const [cx, cy] = back((u0 + u1) / 2, (v0 + v1) / 2);
  return { ok: true, cx, cy, w: u1 - u0, h: v1 - v0, angle, radius: round ? mid : 0 };
}
