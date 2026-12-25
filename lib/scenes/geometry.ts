// Perspective math for the scenes. Pure.
import type { Pt } from "./types";

/** 3×3 matrix, row by row. */
export type Mat3 = [number, number, number, number, number, number, number, number, number];

/** The perspective map that takes four points to four points. */
export function homography(from: Pt[], to: Pt[]): Mat3 {
  const a: number[][] = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = from[i], [u, v] = to[i];
    a.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u], [0, 0, 0, x, y, 1, -v * x, -v * y, v]);
  }
  for (let c = 0; c < 8; c++) {
    let p = c;
    for (let r = c + 1; r < 8; r++) if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r;
    if (Math.abs(a[p][c]) < 1e-12) throw new Error("The four corners don't make a usable shape.");
    [a[c], a[p]] = [a[p], a[c]];
    for (let r = 0; r < 8; r++) {
      if (r === c) continue;
      const f = a[r][c] / a[c][c];
      for (let k = c; k < 9; k++) a[r][k] -= f * a[c][k];
    }
  }
  return [...a.map((row, i) => row[8] / row[i]), 1] as Mat3;
}

export function apply(m: Mat3, [x, y]: Pt): Pt {
  const w = m[6] * x + m[7] * y + m[8];
  return [(m[0] * x + m[1] * y + m[2]) / w, (m[3] * x + m[4] * y + m[5]) / w];
}

export const rectCorners = (w: number, h: number): [Pt, Pt, Pt, Pt] => [[0, 0], [w, 0], [w, h], [0, h]];

/** Scene pixels per inch around a point of the plane. */
export function pixelsPerInch(m: Mat3, [x, y]: Pt): number {
  const o = apply(m, [x, y]), a = apply(m, [x + 0.5, y]), b = apply(m, [x, y + 0.5]);
  return Math.max(Math.hypot(a[0] - o[0], a[1] - o[1]), Math.hypot(b[0] - o[0], b[1] - o[1])) * 2;
}
