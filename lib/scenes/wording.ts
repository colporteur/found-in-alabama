// What buyers read with a scene photo. Pure, used by the gallery.

export type SceneView = {
  url: string;
  /** Follows the title in the picture's alt text. */
  alt: string;
  /** Shown under the photo. */
  note: string;
};

const n = (v: number) => String(Math.round(v * 10) / 10);

export function sceneWording(p: { family: string; sizes: Array<[number, number]>; pieces: number; sizeFrom?: string }): { alt: string; note: string } {
  const [w, h] = p.sizes[0] ?? [0, 0];
  const size = `${n(w)} × ${n(h)} in`;
  if (p.family === "wall6" || p.family === "photowall") {
    const kind = p.family === "wall6" ? "cards" : "photos";
    const which = p.pieces > 6 ? `six of the ${p.pieces} ${kind} in this lot` : `the six ${kind} in this lot`;
    return {
      alt: `six ${kind} from the lot shown framed on a wall`,
      note: `Display idea: ${which}, shown at true size in the scene. You get the ${kind} only. Frames, mats and props aren't included.`,
    };
  }
  // Older postcards say plainly when the size isn't a measurement.
  const at =
    p.sizeFrom === "stated" ? `at the size given in the listing (${size})`
    : p.sizeFrom === "standard" ? `at standard postcard size, about ${h > w ? "3.5 × 5.5" : "5.5 × 3.5"} in`
    : p.sizeFrom === "continental" ? `at continental postcard size, about ${h > w ? "4.1 × 5.8" : "5.8 × 4.1"} in`
    : `at true size in the scene (${size})`;
  const say = (alt: string, piece: string, only: string, props: string) => ({ alt, note: `Display idea: ${piece} ${at}. You get the ${only} only. ${props}` });
  if (p.family === "easel") return say("shown on a small easel", "your card", "card", "The easel, mug and books aren't included.");
  if (p.family === "mantel") return say("shown on a holiday mantel", "your card", "card", "The mantel and decorations aren't included.");
  if (p.family === "card") return say("shown standing on a wooden ledge", "your card", "card", "The ledge, vase and candle aren't included.");
  if (p.family === "dresser") return say("shown in a frame on a dresser", "this photo", "photo", "The frame, mat and props aren't included.");
  if (p.family === "mag") return say("shown standing on a wooden ledge", "this piece", "paper piece", "The ledge, vase and books aren't included.");
  if (p.family === "piano") return say("shown on the music stand of a piano", "this sheet music", "sheet music", "The piano isn't included.");
  if (p.family === "shadow") return say("shown in a shadow box", "this piece", "paper piece", "The shadow box, mat and props aren't included.");
  return {
    alt: "shown framed on a wall",
    note: `Display idea: this piece at true size in the scene (${size}). You get the paper piece only. The frame, mat and props aren't included.`,
  };
}
