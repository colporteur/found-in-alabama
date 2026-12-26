// "In a scene" photos (SCENE-1): the real scan of a piece placed in an empty
// scene, at true size, for Todd's own sites only. Overview: docs/SCENES.md.

export type Pt = [number, number];

/** One empty scene: a picture plus a small file that says, in inches, where
 *  a piece can go. Rendered and photographed scenes use the same format. */
export type Scene = {
  id: string;
  /** easel | wall6 | ad, and later families */
  family: string;
  /** tall | wide | long: only for naming and choosing the picture */
  shape: string;
  origin: "rendered" | "photo";
  /** Reads after "Shown …" in the photo's alt text. */
  alt: string;
  image: string;
  /** PNG with transparency: whatever stands in front of the piece. */
  front?: string;
  /** Pixel size of the image; corners below are in these pixels. */
  size: [number, number];
  /** A flat rectangle of KNOWN size in the scene. Its four corners in the
   *  picture (top left, top right, bottom right, bottom left) carry both the
   *  perspective and the scale. */
  plane: { inches: [number, number]; corners: [Pt, Pt, Pt, Pt] };
  mount:
    | { kind: "stand" }
    /** Window mat: covers `overlap` inches of each edge, as a real one does. */
    | { kind: "mat"; overlap: number; bevel: number };
  /** Where pieces go, in plane inches from the plane's top left. */
  slots: Array<{
    /** bottom: stands on `at`. center: centered on `at`. */
    anchor: "bottom" | "center";
    at: Pt;
    /** Largest piece (w, h) in inches. */
    max: Pt;
    /** Frame opening (w, h), for choosing the frame that suits a piece. */
    opening?: Pt;
  }>;
  /** Contact shadow behind a standing piece, in inches. */
  shadow?: { dx: number; dy: number; blur: number; opacity: number };
  /** Shadow on the surface below: a second known plane. `x` is the middle of
   *  the piece on it, from/to the depth range, shift the lean to the right. */
  cast?: { inches: Pt; corners: [Pt, Pt, Pt, Pt]; x: number; from: number; to: number; shift: number; blur: number; opacity: number };
};

/** Where the piece is inside its scan, and how big it really is. */
export type PieceSpec = {
  /** Center in scan pixels, size in scan pixels, tilt in radians (clockwise). */
  cx: number;
  cy: number;
  w: number;
  h: number;
  angle: number;
  /** True size in inches, same orientation as w and h. */
  widthIn: number;
  heightIn: number;
  /** Rounded corners, in inches (0 = square). */
  radiusIn: number;
  /** recorded: saved at scanning. scan: measured from a scan of known resolution.
   *  The rest are older postcards (older.ts): the listing gives it, or inferred from the shape. */
  sizeFrom: "recorded" | "scan" | "stated" | "standard" | "continental";
};

export type Held = { ok: false; reason: string };
