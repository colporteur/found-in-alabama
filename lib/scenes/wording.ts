// What buyers read with a scene photo. Pure, used by the gallery.

export type SceneView = {
  url: string;
  /** Follows the title in the picture's alt text. */
  alt: string;
  /** Shown under the photo. */
  note: string;
};

const n = (v: number) => String(Math.round(v * 10) / 10);

export function sceneWording(p: { family: string; sizes: Array<[number, number]>; pieces: number }): { alt: string; note: string } {
  const [w, h] = p.sizes[0] ?? [0, 0];
  const size = `${n(w)} × ${n(h)} in`;
  if (p.family === "wall6") {
    const which = p.pieces > 6 ? `Six of the ${p.pieces} cards in this lot` : "The six cards in this lot";
    return {
      alt: "six cards from the lot shown framed on a wall",
      note: `Display idea: ${which.charAt(0).toLowerCase() + which.slice(1)}, shown at true size in the scene. You get the cards only. Frames, mats and props aren't included.`,
    };
  }
  if (p.family === "easel")
    return {
      alt: "shown on a small easel",
      note: `Display idea: your card at true size in the scene (${size}). You get the card only. The easel, mug and books aren't included.`,
    };
  return {
    alt: "shown framed on a wall",
    note: `Display idea: this piece at true size in the scene (${size}). You get the paper piece only. The frame, mat and props aren't included.`,
  };
}
