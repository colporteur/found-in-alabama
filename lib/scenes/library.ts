// The scene library: every <id>.json in lib/scenes/plates with its pictures.
// next.config.mjs ships this folder with the routes that use it.
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import type { Plate } from "./compose";
import type { Scene } from "./types";

const DIR = path.join(process.cwd(), "lib", "scenes", "plates");
let cached: Promise<Scene[]> | null = null;

/** Problems with a scene file, in plain words (empty = fine). */
export function checkScene(s: Scene): string[] {
  const out: string[] = [];
  if (!s.id || !s.family || !s.image || !s.alt) out.push("id, family, image and alt are all needed");
  if (!(s.plane?.inches?.[0] > 0 && s.plane?.inches?.[1] > 0) || s.plane?.corners?.length !== 4) out.push("plane needs its size in inches and four corners");
  else {
    const c = s.plane.corners;
    const turn = (a: number) => {
      const [p, q, r] = [c[a], c[(a + 1) % 4], c[(a + 2) % 4]];
      return (q[0] - p[0]) * (r[1] - q[1]) - (q[1] - p[1]) * (r[0] - q[0]);
    };
    if (![0, 1, 2, 3].every((i) => turn(i) > 0)) out.push("corners must go top left, top right, bottom right, bottom left");
  }
  if (!s.slots?.length) out.push("at least one slot is needed");
  return out;
}

export function loadScenes(dir = DIR): Promise<Scene[]> {
  const read = async () => {
    const files = (await readdir(dir)).filter((f) => f.endsWith(".json")).sort();
    const scenes = await Promise.all(files.map(async (f) => JSON.parse(await readFile(path.join(dir, f), "utf8")) as Scene));
    for (const s of scenes) {
      const bad = checkScene(s);
      if (bad.length) throw new Error(`Scene ${s.id ?? "?"}: ${bad.join("; ")}`);
    }
    return scenes;
  };
  if (dir !== DIR) return read();
  return (cached ??= read().catch((e) => { cached = null; throw e; }));
}

export async function loadPlate(scene: Scene, dir = DIR): Promise<Plate> {
  const [image, front] = await Promise.all([
    readFile(path.join(dir, scene.image)),
    scene.front ? readFile(path.join(dir, scene.front)) : Promise.resolve(null),
  ]);
  return { scene, image, front };
}
