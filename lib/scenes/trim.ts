// The piece's real edge inside a Scanroom crop. Crops often keep a thin rim of
// scanner bed (dark) or backing (cool white), which would show as a border and
// make the piece read slightly too big. This finds the four edges, allowing a
// small tilt. A piece that isn't a plain rectangle is held: cut to shape, torn,
// or with a tab, ribbon or tail past its edge that trimming would cut off.
import type { Held } from "./types";

type Raw = { data: Buffer; width: number; height: number; channels: number };
export type Trimmed = { ok: true; cx: number; cy: number; w: number; h: number; angle: number };

/** A stray bit of edge this small (inches) doesn't count. */
const NEAR = 0.05;

/** Two or more corners missing: an oval, a die cut, a torn-off end. */
export function cornersCut({ data, width: W, height: H, channels: C }: Raw, ppi: number): boolean {
  const reach = Math.round(0.35 * ppi);
  let cut = 0;
  for (const [x0, y0, dx, dy] of [[0, 0, 1, 1], [W - 1, 0, -1, 1], [W - 1, H - 1, -1, -1], [0, H - 1, 1, -1]]) {
    let bed = 0;
    for (let k = 0; k < reach; k++) {
      const o = ((y0 + dy * k) * W + x0 + dx * k) * C, hi = Math.max(data[o], data[o + 1], data[o + 2]), lo = Math.min(data[o], data[o + 1], data[o + 2]);
      if ((hi < 118 && hi - lo < 26) || (lo > 205 && hi - lo < 22 && data[o + 2] >= data[o] - 3)) bed++;
    }
    if (bed > reach * 0.85) cut++;
  }
  return cut >= 2;
}

export function trimToPiece(img: Raw, ppi: number): Trimmed | Held {
  const { data, width: W, height: H, channels: C } = img;
  const held = (reason: string): Held => ({ ok: false, reason });
  const bed = (x: number, y: number): 0 | 1 | 2 => {
    const o = (y * W + x) * C, r = data[o], g = data[o + 1], b = data[o + 2];
    const hi = Math.max(r, g, b), lo = Math.min(r, g, b);
    if (hi < 118 && hi - lo < 26) return 1; // bed
    if (lo > 205 && hi - lo < 22 && b >= r - 3) return 2; // backing; paper is warmer
    return 0;
  };
  // Each side as (position along it, distance in from it).
  const sides = [
    { n: W, deep: H, at: (i: number, d: number) => bed(i, d) },
    { n: H, deep: W, at: (i: number, d: number) => bed(W - 1 - d, i) },
    { n: W, deep: H, at: (i: number, d: number) => bed(i, H - 1 - d) },
    { n: H, deep: W, at: (i: number, d: number) => bed(d, i) },
  ];
  const near = Math.max(2, NEAR * ppi);
  const lines: Array<{ a: number; b: number }> = []; // depth = a + b * i
  for (const s of sides) {
    const limit = Math.round(Math.min(s.deep * 0.12, 0.7 * ppi));
    const best = { cost: Infinity, a: 0, b: 0, out: 0, into: 0 };
    let anyBed = false;
    for (const kind of [1, 2] as const) {
      const pts: Array<[number, number]> = [];
      let rim = 0, m = 0;
      for (let i = Math.round(s.n * 0.02); i < s.n * 0.98; i += 2) {
        let d = 0;
        m++;
        // Two pixels of something else end the bed; dust doesn't.
        while (d < limit && (s.at(i, d) === kind || s.at(i, d + 1) === kind)) d++;
        if (d > 1) rim++;
        pts.push([i, d]);
      }
      if (rim < m * 0.1) continue;
      // A dark or white picture right to the edge runs deep everywhere: not a rim.
      const deep = pts.filter((p) => p[1] >= limit).length / m;
      if (deep > 0.5) continue;
      anyBed = true;
      // Best straight line: try pairs of points well apart.
      const step = Math.max(1, Math.floor(pts.length / 24));
      for (let p = 0; p < pts.length; p += step) for (let q = p + step * 6; q < pts.length; q += step) {
        const b = (pts[q][1] - pts[p][1]) / (pts[q][0] - pts[p][0]), a = pts[p][1] - b * pts[p][0];
        if (Math.abs(b) > 0.05) continue;
        let out = 0, into = 0;
        for (const [i, d] of pts) { const e = d - (a + b * i); if (e < -near) out++; else if (e > near) into++; }
        const cost = out + into;
        if (cost < best.cost) Object.assign(best, { cost, a, b, out: out / m, into: into / m });
      }
    }
    if (!anyBed) { lines.push({ a: 0, b: 0 }); continue; }
    if (best.out > 0.035) return held("part of the piece sticks out past its edge");
    // Dark art touching the rim reads as bed too, so a few deep runs are normal.
    if (best.into > 0.3) return held("the piece isn't a plain rectangle (cut to shape or torn)");
    lines.push({ a: Math.max(0, best.a), b: best.a <= 0 && best.b <= 0 ? 0 : best.b });
  }
  // Four edges → one rectangle: tilt from the average, depth at the middles.
  const [t, r, b, l] = lines, mid = (e: { a: number; b: number }, n: number) => Math.max(0, e.a + (e.b * n) / 2);
  const tilts = [t.b, r.b, -b.b, -l.b].filter((_, i) => lines[i].a > 0 || lines[i].b !== 0);
  const angle = tilts.length ? Math.atan(tilts.reduce((x, y) => x + y, 0) / tilts.length) : 0;
  if (tilts.some((x) => Math.abs(Math.atan(x) - angle) > 0.03)) return held("the piece's edges don't make a clean rectangle");
  const T = mid(t, W), R = mid(r, H), B = mid(b, W), Lf = mid(l, H);
  const hair = lines.some((e) => e.a > 0) ? 0.008 * ppi : 0; // just inside the edge
  const w = (W - Lf - R) * Math.cos(angle) - 2 * hair, h = (H - T - B) * Math.cos(angle) - 2 * hair;
  if (w < W * 0.7 || h < H * 0.7) return held("too much of the scan is scanner bed");
  return { ok: true, cx: (Lf + W - R) / 2, cy: (T + H - B) / 2, w, h, angle };
}
