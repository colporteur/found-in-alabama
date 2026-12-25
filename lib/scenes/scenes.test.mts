// npx tsx --test lib/scenes/scenes.test.mts
import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import { chooseFamily, pickScene, titlePieces } from "./choose";
import { composeScene, type Piece } from "./compose";
import { findPiece } from "./find-piece";
import { apply, homography, rectCorners } from "./geometry";
import { checkScene, loadPlate, loadScenes } from "./library";
import { measurePiece, sizePair } from "./size";
import type { Pt, Scene } from "./types";
import { sceneWording } from "./wording";

const flat = (w: number, h: number, c: string) => sharp({ create: { width: w, height: h, channels: 3, background: c } });
const rawOf = async (b: Buffer) => { const { data, info } = await sharp(b).removeAlpha().raw().toBuffer({ resolveWithObject: true }); return { data, width: info.width, height: info.height, channels: info.channels }; };

/** A plain gray wall seen at an angle, 10 × 8 inches marked on it. */
const corners: [Pt, Pt, Pt, Pt] = [[100, 80], [1080, 130], [1060, 900], [120, 930]];
const scene = (over: Partial<Scene> = {}): Scene => ({
  id: "test", family: "ad", shape: "tall", origin: "rendered", alt: "x", image: "x.jpg", size: [1200, 1000],
  plane: { inches: [10, 8], corners }, mount: { kind: "stand" }, slots: [{ anchor: "center", at: [5, 4], max: [8, 6] }], ...over,
});
const plate = async (s: Scene) => ({ scene: s, image: await flat(1200, 1000, "#808080").png().toBuffer(), front: null });
const piece = async (w: number, h: number, dpi: number, color: string): Promise<Piece> => {
  const scan = await flat(Math.round(w * dpi), Math.round(h * dpi), color).png().toBuffer();
  const m = await measurePiece(scan, `${w}x${h}in`);
  assert.ok(m.ok);
  return { ...m, scan };
};

test("homography carries corners to corners", () => {
  const H = homography(rectCorners(10, 8), corners);
  rectCorners(10, 8).forEach((p, i) => apply(H, p).forEach((v, k) => assert.ok(Math.abs(v - corners[i][k]) < 1e-6)));
});

test("a piece covers exactly its true inches, at any scan resolution", async () => {
  const back = homography(corners, rectCorners(10, 8));
  for (const dpi of [150, 300, 600]) {
    const p = await piece(5.5, 3.5, dpi, "#c01020");
    const { data, width, height, channels } = await rawOf((await composeScene(await plate(scene()), [p])).jpeg);
    let x0 = 99, x1 = -99, y0 = 99, y1 = -99;
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const i = (y * width + x) * channels;
      if (data[i] < 170 || data[i + 1] > 60) continue;
      const [u, v] = apply(back, [x + 0.5, y + 0.5]);
      x0 = Math.min(x0, u); x1 = Math.max(x1, u); y0 = Math.min(y0, v); y1 = Math.max(y1, v);
    }
    assert.ok(Math.abs(x1 - x0 - 5.5) < 0.03, `${dpi} dpi: ${x1 - x0} wide`);
    assert.ok(Math.abs(y1 - y0 - 3.5) < 0.03, `${dpi} dpi: ${y1 - y0} high`);
  }
});

test("the piece's colors are not changed", async () => {
  for (const color of ["#f4ead2", "#1c2a44", "#b23a2e", "#7a8f5c", "#ffffff", "#000000"]) {
    const want = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
    const { data, width, channels } = await rawOf((await composeScene(await plate(scene({ mount: { kind: "mat", overlap: 0.125, bevel: 0.06 } })), [await piece(6, 5, 200, color)])).jpeg);
    for (const [x, y] of [[590, 500], [420, 380], [780, 640]]) {
      const i = (y * width + x) * channels;
      want.forEach((c, k) => assert.ok(Math.abs(data[i + k] - c) <= 2, `${color} became ${data[i]},${data[i + 1]},${data[i + 2]}`));
    }
  }
});

test("a recorded size must match the scan's shape; swapped numbers are put right", async () => {
  const tall = await flat(2470, 3251, "#fff").png().toBuffer(); // the real case: "10.8x8.2" on a turned photo
  const m = await measurePiece(tall, "10.8x8.2");
  assert.ok(m.ok && Math.abs(m.widthIn - 8.23) < 0.05 && Math.abs(m.heightIn - 10.84) < 0.05);
  assert.equal((await measurePiece(tall, "5x7in")).ok, false);
  assert.equal((await measurePiece(tall, null)).ok, false); // no size, unknown sheet: held, never guessed
  assert.deepEqual(sizePair("9.3x12.2in"), [9.3, 12.2]);
});

/** A document-scanner sheet with a card on it. */
async function sheet(o: { w: number; h: number; x: number; y: number; tilt: number; border: string; radius?: number }) {
  const W = 1181, H = 787, ppi = 200;
  const cx = (o.x + o.w / 2) * ppi, cy = (o.y + o.h / 2) * ppi, r = (o.radius ?? 0) * ppi;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><defs><filter id="b"><feGaussianBlur stdDeviation="5"/></filter></defs>
    <rect width="${W}" height="${H}" fill="#f2f4f4"/><rect width="24" height="${H}" fill="#fffafb"/>
    <g transform="translate(${cx} ${cy}) rotate(${o.tilt})">
      <rect x="${(-o.w / 2) * ppi - 3}" y="${(-o.h / 2) * ppi + 1}" width="${o.w * ppi + 6}" height="${o.h * ppi + 4}" rx="${r}" fill="#444" opacity=".7" filter="url(#b)"/>
      <rect x="${(-o.w / 2) * ppi}" y="${(-o.h / 2) * ppi}" width="${o.w * ppi}" height="${o.h * ppi}" rx="${r}" fill="${o.border}"/>
      <rect x="${(-o.w / 2 + 0.25) * ppi}" y="${(-o.h / 2 + 0.25) * ppi}" width="${(o.w - 0.5) * ppi}" height="${(o.h - 0.5) * ppi}" fill="#3f7fa8"/>
    </g></svg>`;
  return rawOf(await sharp(Buffer.from(svg)).png().toBuffer());
}

test("the card is found on a scanner sheet: size, tilt, rounded corners", async () => {
  for (const tilt of [-1.5, 0, 0.8]) {
    const f = findPiece(await sheet({ w: 5.5, h: 3.5, x: 0.2, y: 0.2, tilt, border: "#f3e6cd" }), 200);
    assert.ok(f.ok, "not found");
    assert.ok(Math.abs(f.w / 200 - 5.5) < 0.05 && Math.abs(f.h / 200 - 3.5) < 0.05, `${f.w / 200} x ${f.h / 200}`);
    assert.ok(Math.abs((f.angle * 180) / Math.PI - tilt) < 0.15);
    assert.equal(f.radius, 0);
  }
  const r = findPiece(await sheet({ w: 5.4, h: 3.5, x: 0.2, y: 0.2, tilt: 0.4, border: "#4f8f6a", radius: 0.3 }), 200);
  assert.ok(r.ok && Math.abs(r.radius / 200 - 0.3) < 0.08);
});

test("an empty or unclear sheet is held", async () => {
  assert.equal(findPiece(await rawOf(await flat(1181, 787, "#f3f5f5").png().toBuffer()), 200).ok, false);
  assert.equal(findPiece(await rawOf(await flat(1181, 787, "#305070").png().toBuffer()), 200).ok, false);
});

const listing = (title: string, over = {}) => ({ title, siteCategory: "", storeCategories: [] as string[], pieces: 1, ...over });
test("which scene suits which listing", () => {
  const pc = { siteCategory: "Collectibles:Postcards" };
  assert.equal(chooseFamily(listing("Vintage 1909 Bridge of Sighs Pittsburg PA", pc)).family, "easel");
  assert.equal(chooseFamily(listing("Lot of 8 Arizona Chrome Postcards", { ...pc, pieces: 8 })).family, "wall6");
  assert.equal(chooseFamily(listing("Lot of 3 Postcards", { ...pc, pieces: 3 })).family, null); // never five cards that aren't in the sale
  assert.equal(chooseFamily(listing("1967 The Big Mouth Movie Print Ad", { storeCategories: ["Print Ads"] })).family, "ad");
  assert.equal(chooseFamily(listing("Souvenir Folder Postcards Lookout Mountain", pc)).family, null);
  assert.equal(chooseFamily(listing("1978 Chippewa Boots Dealer Catalog", { storeCategories: ["Advertising Ephemera"] })).family, null);
  assert.equal(chooseFamily(listing("Simplicity 8123 Sewing Pattern", { storeCategories: ["Sewing Patterns"] })).family, null);
  // Real titles that a first version got wrong.
  for (const t of ["Hot Springs National Park Arkansas AR Route 70 Scene Postcard Tichnor White", "Birthday Greetings Embossed Pink Wild Roses Lake Scene Germany Ser 541 Postcard",
    "Times Square at Night New York City Neon Pepsi-Cola Chevrolet Bond Signs Chrome", "Ridgway PA Elk County Fall Foliage View US 219 Chrome Postcard 1959 TB Slogan"])
    assert.equal(chooseFamily(listing(t, { ...pc, pieces: titlePieces(t) })).family, "easel", t);
  assert.deepEqual(["Lot of 8 Arizona Chrome Postcards", "Vintage Birthday Postcards", "Set of 4 Print Ads", "Two Women RPPC 1908"].map(titlePieces), [8, 2, 4, 1]);
  assert.equal(chooseFamily(listing("NAPA Valley Pants", { storeCategories: ["Women's Clothing"] })).family, null);
});

test("every scene in the library is sound, and pieces get the right picture", async () => {
  const all = await loadScenes();
  assert.equal(all.length, 12);
  for (const s of all) {
    assert.deepEqual(checkScene(s), []);
    const p = await loadPlate(s);
    const m = await sharp(p.image).metadata();
    assert.deepEqual([m.width, m.height], s.size, s.id);
    const H = homography(rectCorners(...s.plane.inches), s.plane.corners);
    for (const slot of s.slots) { // the biggest allowed piece stays inside the picture
      const [w, h] = slot.max, [x, y] = slot.at, top = slot.anchor === "bottom" ? y - h : y - h / 2;
      for (const c of [[x - w / 2, top], [x + w / 2, top], [x + w / 2, top + h], [x - w / 2, top + h]] as Pt[]) {
        const [a, b] = apply(H, c);
        assert.ok(a > 0 && b > 0 && a < s.size[0] && b < s.size[1], `${s.id}: runs out of the picture`);
      }
    }
  }
  const pick = (f: string, w: number, h: number, n = 1) => pickScene(all, f, Array(n).fill({ widthIn: w, heightIn: h }))?.id ?? null;
  assert.equal(pick("easel", 5.5, 3.5), "easel-wide");
  assert.equal(pick("easel", 3.5, 5.5), "easel-tall");
  assert.equal(pick("wall6", 5.5, 3.5, 6), "wall6-wide");
  assert.equal(pick("wall6", 3.5, 5.5, 6), "wall6-tall");
  assert.equal(pick("wall6", 5.5, 3.5, 5), null);
  assert.equal(pick("ad", 8.2, 10.8), "ad-medium-tall");
  assert.equal(pick("ad", 9.3, 12.2), "ad-large-tall");
  assert.equal(pick("ad", 5.7, 13.2), "ad-long-tall");
  assert.equal(pick("ad", 13.2, 5.7), "ad-long-wide");
  assert.equal(pick("ad", 3.4, 4.7), "ad-small-tall");
  assert.equal(pick("ad", 21, 30), null);
});

test("wording says what is and isn't included", () => {
  assert.match(sceneWording({ family: "easel", sizes: [[5.5, 3.5]], pieces: 1 }).note, /5\.5 × 3\.5 in.*easel, mug and books aren't included/);
  assert.match(sceneWording({ family: "ad", sizes: [[8.23, 10.84]], pieces: 1 }).note, /8\.2 × 10\.8 in.*frame, mat and props aren't included/);
  assert.match(sceneWording({ family: "wall6", sizes: [[5.5, 3.5]], pieces: 8 }).note, /six of the 8 cards in this lot/);
});
