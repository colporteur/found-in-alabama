// npx tsx --test lib/scenes/scenes.test.mts
import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import { chooseFamilies, pickFrom, pickScene, titlePieces } from "./choose";
import { composeScene, type Piece } from "./compose";
import { findPiece } from "./find-piece";
import { apply, homography, rectCorners } from "./geometry";
import { checkScene, loadPlate, loadScenes } from "./library";
import { measureOlder, sizeFromShape, statedSizes } from "./older";
import { trimToPiece } from "./trim";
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
/** The first choice of scene, or null. */
const fam = (l: Parameters<typeof chooseFamilies>[0]) => chooseFamilies(l).families[0] ?? null;

test("which scene suits which listing", () => {
  const pc = { siteCategory: "Collectibles:Postcards" };
  assert.equal(fam(listing("Vintage 1909 Bridge of Sighs Pittsburg PA", pc)), "easel");
  assert.equal(fam(listing("Lot of 8 Arizona Chrome Postcards", { ...pc, pieces: 8 })), "wall6");
  assert.equal(fam(listing("Lot of 3 Postcards", { ...pc, pieces: 3 })), null); // never five cards that aren't in the sale
  assert.equal(fam(listing("1967 The Big Mouth Movie Print Ad", { storeCategories: ["Print Ads"] })), "bar");
  assert.equal(fam(listing("1959 Bayer Aspirin Print Ad Virus Colds Flu", { storeCategories: ["Print Ads"] })), "ad");
  assert.equal(fam(listing("Souvenir Folder Postcards Lookout Mountain", pc)), null);
  assert.equal(fam(listing("1978 Chippewa Boots Dealer Catalog", { storeCategories: ["Advertising Ephemera"] })), null);
  assert.equal(fam(listing("Simplicity 8123 Sewing Pattern", { storeCategories: ["Sewing Patterns"] })), null);
  // Real titles that a first version got wrong.
  for (const t of ["Hot Springs National Park Arkansas AR Route 70 Scene Postcard Tichnor White", "Birthday Greetings Embossed Pink Wild Roses Lake Scene Germany Ser 541 Postcard",
    "Times Square at Night New York City Neon Pepsi-Cola Chevrolet Bond Signs Chrome", "Ridgway PA Elk County Fall Foliage View US 219 Chrome Postcard 1959 TB Slogan"])
    assert.equal(fam(listing(t, { ...pc, pieces: titlePieces(t) })), "easel", t);
  assert.deepEqual(["Lot of 8 Arizona Chrome Postcards", "Vintage Birthday Postcards", "Set of 4 Print Ads", "Two Women RPPC 1908"].map(titlePieces), [8, 2, 4, 1]);
  assert.equal(fam(listing("NAPA Valley Pants", { storeCategories: ["Women's Clothing"] })), null);
});

test("every scene in the library is sound, and pieces get the right picture", async () => {
  const all = await loadScenes();
  assert.equal(all.length, 56);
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
  assert.equal(pick("wall6", 5.5, 3.5, 6), "wall6-cards-wide");
  assert.equal(pick("wall6", 3.5, 5.5, 6), "wall6-cards-tall");
  const mixed = [0, 1, 0, 0, 1, 0].map((t) => (t ? { widthIn: 3.5, heightIn: 5.5 } : { widthIn: 5.5, heightIn: 3.5 }));
  assert.equal(pickScene(all, "wall6", mixed)?.id, "wall6-wide"); // square frames take both ways up
  assert.equal(pick("wall6", 5.5, 3.5, 5), null);
  assert.equal(pick("ad", 8.2, 10.8), "ad-11x14-tall");
  assert.equal(pick("ad", 9.3, 12.2), "ad-12x16-tall");
  assert.equal(pick("ad", 5.7, 13.2), "ad-9x16-tall");
  assert.equal(pick("ad", 13.2, 5.7), "ad-9x16-wide");
  assert.equal(pick("ad", 2.2, 13.2), "ad-5x16-tall");
  assert.equal(pick("ad", 3.4, 4.7), "ad-7x9-tall");
  assert.equal(pick("ad", 10.5, 13.5), "ad-14x17-tall");
  assert.equal(pick("ad", 6.6, 8.8), "ad-9x12-tall");
  assert.equal(pick("ad", 21, 30), null);
});

test("wording says what is and isn't included", () => {
  assert.match(sceneWording({ family: "easel", sizes: [[5.5, 3.5]], pieces: 1 }).note, /5\.5 × 3\.5 in.*easel, mug and books aren't included/);
  assert.match(sceneWording({ family: "ad", sizes: [[8.23, 10.84]], pieces: 1 }).note, /8\.2 × 10\.8 in.*frame, mat and props aren't included/);
  assert.match(sceneWording({ family: "wall6", sizes: [[5.5, 3.5]], pieces: 8 }).note, /six of the 8 cards in this lot/);
});

/** An eBay copy: a picture centered on a white 1600 px square. */
async function ebayCopy(inner: Buffer, w: number, h: number) {
  const img = await sharp(inner).resize(w, h, { fit: "fill" }).png().toBuffer();
  return sharp({ create: { width: 1600, height: 1600, channels: 3, background: "#fff" } }).composite([{ input: img, gravity: "center" }]).jpeg({ quality: 88 }).toBuffer();
}
const art = (w: number, h: number, bed = 0) => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="#303236"/>
  <rect y="${bed}" width="${w}" height="${h - bed}" fill="#d9c9a2"/><rect x="60" y="${60 + bed}" width="${w - 120}" height="${h - 120 - bed}" fill="#5d8fb0"/></svg>`)).png().toBuffer();

test("older postcards: size from the shape and the listing's words", async () => {
  const at = async (shape: number, text = "", bed = 0) => {
    const h = Math.round(1600 / shape);
    return measureOlder(await ebayCopy(await art(1600, h, bed), 1600, h), "Vintage Postcard", text);
  };
  const std = await at(1.57);
  assert.ok(std.ok && std.basis === "standard" && Math.abs(std.widthIn - 5.5) < 0.06 && Math.abs(std.heightIn - 3.5) < 0.06);
  const cont = await at(1.41);
  assert.ok(cont.ok && cont.basis === "continental" && Math.abs(cont.widthIn - 5.83) < 0.1);
  // The photo beats the word: a standard-shaped card called continental is standard.
  const word = await at(1.57, "Type: Continental Postcard");
  assert.ok(word.ok && word.basis === "standard");
  const said = await at(1.476, "Dimensions: Approx. 6.2 x 4.2 inches");
  assert.ok(said.ok && said.basis === "stated" && said.widthIn === 6.2 && said.heightIn === 4.2);
  assert.equal((await at(1.57, "Vintage oversized postcard")).ok, false);
  assert.equal((await at(1.57, "Souvenir folder, fold-out")).ok, false);
  assert.equal((await at(1.57, "Dimensions: 9 x 4 inches")).ok, false);
  assert.equal((await at(2.4)).ok, false);
  assert.equal((await at(1.57, "", 20)).ok, false); // dark scanner bed along the top
  assert.equal((await measureOlder(await flat(1600, 1600, "#777").png().toBuffer(), "Postcard", "")).ok, false);
});

test("older postcards: a whole scanner sheet is measured", async () => {
  const r = await sheet({ w: 5.4, h: 3.45, x: 0.22, y: 0.2, tilt: 0.5, border: "#f3e6cd" });
  const png = await sharp(r.data, { raw: { width: r.width, height: r.height, channels: r.channels as 3 } }).png().toBuffer();
  const m = await measureOlder(await ebayCopy(png, 1600, 1067), "Vintage Postcard", "Continental size");
  assert.ok(m.ok && m.basis === "scan", JSON.stringify(m));
  assert.ok(m.ok && Math.abs(m.widthIn - 5.4) < 0.06 && Math.abs(m.heightIn - 3.45) < 0.06);
});

test("sizes are read out of listing text", () => {
  assert.deepEqual(statedSizes("Dimensions: Approx. 4.1 x 5.9 inches"), [[5.9, 4.1]]);
  assert.deepEqual(statedSizes('3 1/2 x 5 1/2"'), [[5.5, 3.5]]);
  assert.deepEqual(statedSizes("10.5 x 14.8 cm").map((s) => s.map((v) => Math.round(v * 10) / 10)), [[5.8, 4.1]]);
  assert.deepEqual(statedSizes("4x4 truck, Lot 3 x 5"), []);
  assert.ok(sizeFromShape(1.57, "Size: standard (3.5 x 5.5 inches)").ok);
});

test("wording says when a size is standard, not measured", () => {
  const say = (sizeFrom: string, s: [number, number] = [5.47, 3.52]) => sceneWording({ family: "easel", sizes: [s], pieces: 1, sizeFrom }).note;
  assert.match(say("standard"), /at standard postcard size, about 5\.5 × 3\.5 in\. You get the card only/);
  assert.match(say("standard", [3.5, 5.5]), /about 3\.5 × 5\.5 in/);
  assert.match(say("continental", [5.8, 4.15]), /continental postcard size, about 5\.8 × 4\.1 in/);
  assert.match(say("stated", [6.2, 4.2]), /size given in the listing \(6\.2 × 4\.2 in\)/);
  assert.match(say("scan"), /at true size/);
});

test("cards, photos, music, magazines and letters get their own scenes", () => {
  const f = (title: string, siteCategory: string, more = {}) => chooseFamilies(listing(title, { siteCategory, pieces: titlePieces(title), ...more })).families as string[];
  const card = "Collectibles:Paper:Vintage Greeting Cards:Birthday", photo = "Collectibles:Photographic Images:Photographs", pc = "Collectibles:Postcards";
  assert.deepEqual(f("Vtg Gibson Anniversary Card Couple Pink Convertible Car", card), ["card", "mag"]);
  assert.equal(f("Vtg Christmas Card Hurray Santa's Coming", card)[0], "mantel");
  assert.deepEqual(f("Vintage Die Cut Valentine Card Cartoon Duck", card), []);
  assert.deepEqual(f("Vintage Christmas Postcard Children Sledding Wreath", pc), ["mantel", "easel"]);
  assert.deepEqual(f("Christmas Cove Maine Harbor Postcard", pc)[1], "easel");
  assert.equal(f("Early 1900s US Navy Battleship Photo", photo)[0], "dresser");
  assert.deepEqual(f("J. E. Whitney Stereoview Minnehaha Falls", "Collectibles:Photographic Images:Stereoviews & Stereoscopes"), []);
  assert.deepEqual(f("Lot of 6 Antique 1920s Era Snapshot Photos", photo), ["photowall"]);
  assert.deepEqual(f("2 WWII Photos Camp Livingston", photo), []); // never photos that aren't in the sale
  assert.equal(f("Gypsy Love Song Vintage Sheet Music Victor Herbert", "Musical Instruments & Gear:Sheet Music & Song Books:Vintage & Antique")[0], "piano");
  assert.deepEqual(f("Best of Dan Coates Easy Piano Songbook", "Musical Instruments & Gear:Sheet Music & Song Books:Contemporary"), []);
  assert.equal(f("Life Magazine January 19 1942", "Books & Magazines:Magazines")[0], "mag");
  assert.equal(f("1943 WWII Soldier Letter Walter Reed", "Collectibles:Paper:Correspondence:1900-49")[0], "shadow");
  assert.deepEqual(f("1992 Space Station Hologram First Day Cover Army", "Stamps:United States:Covers:FDCs"), []);
  const ad = { storeCategories: ["Print Ads"] };
  assert.equal(f("Vtg Allied Van Lines Print Ad Kangaroo", "Ads", ad)[0], "garage");
  assert.equal(f("1950s Kellogg's Corn Flakes Print Ad", "Ads", ad)[0], "kitchen");
  assert.deepEqual(f("1951 Medical Clinic Receipt Birmingham", "Collectibles:Paper:Ephemera:1940-59", { storeCategories: ["Alabama Ephemera"] }), []);
});

test("a setting gives way to the plain frame when its mat would be too wide", async () => {
  const all = await loadScenes();
  const pick = (families: string[], widthIn: number, heightIn: number) => pickFrom(all, families as never, [{ widthIn, heightIn }])?.scene.id;
  assert.equal(pick(["bar", "ad"], 8.2, 10.8), "bar-11x14-tall");
  assert.equal(pick(["bar", "ad"], 2.4, 3.7), "ad-5x7-tall");
  assert.equal(pick(["garage", "ad"], 2.2, 13.2), "ad-5x16-tall");
  assert.equal(pick(["card", "mag"], 5, 6), "card-any");
  assert.equal(pick(["card", "mag"], 8.1, 11), "mag-any");
  assert.equal(pick(["dresser", "ad"], 3.5, 5), "dresser-7x9-tall");
  assert.equal(pick(["dresser", "ad"], 10, 8), "dresser-10x12-wide");
  assert.equal(pick(["dresser", "ad"], 11, 14), "ad-14x17-tall");
  assert.equal(pick(["piano", "mag"], 9.1, 12), "piano-any");
  assert.equal(pick(["mag"], 16.3, 11.6), undefined);
});

/** A crop with a rim of scanner bed: the piece is `inner`, tilted, on `bed`. 150 px per inch. */
async function crop(bed: string, w: number, h: number, body: string) {
  const { data, info } = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="${bed}"/>${body}</svg>`)).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return trimToPiece({ data, width: info.width, height: info.height, channels: info.channels }, 150);
}
test("the scanner's rim is trimmed off, and only the rim", async () => {
  const piece = (x: number, y: number, w: number, h: number, more = "") => `<g transform="rotate(0.5 ${x + w / 2} ${y + h / 2})"><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#e8c9a8"/><rect x="${x + 40}" y="${y + 40}" width="${w - 80}" height="${h - 80}" fill="#7a4030"/>${more}</g>`;
  for (const bed of ["#4a464c", "#e4eaee"]) {
    const r = await crop(bed, 660, 860, piece(12, 14, 630, 828));
    assert.ok(r.ok, JSON.stringify(r));
    assert.ok(r.ok && Math.abs(r.w - 630) < 7 && Math.abs(r.h - 828) < 7 && Math.abs(r.angle - 0.0087) < 0.004, JSON.stringify(r));
  }
  const tight = await crop("#e8c9a8", 600, 800, "");
  assert.ok(tight.ok && tight.w === 600 && tight.h === 800 && tight.angle === 0);
  // A tail past the edge would be cut off, and an oval isn't a rectangle.
  assert.equal((await crop("#e4eaee", 700, 860, piece(12, 14, 630, 828, `<circle cx="650" cy="430" r="40" fill="#7a4030"/>`))).ok, false);
  assert.equal((await crop("#4a464c", 660, 860, `<ellipse cx="330" cy="430" rx="325" ry="425" fill="#e8c9a8"/>`)).ok, false);
});

test("a piece that ran off the scanner is held", async () => {
  const buf = await flat(1755, 2400, "#ddccaa").png().toBuffer();
  assert.equal((await measurePiece(buf, "5.8+x8")).ok, false);
  const wide = await measurePiece(await flat(3510, 4560, "#ddccaa").png().toBuffer(), "11.7x15.2");
  assert.ok(!wide.ok && /as wide as the scanner/.test(wide.reason));
});

test("each new scene says what isn't included", () => {
  const say = (family: string, pieces = 1) => sceneWording({ family, sizes: [[5, 7]], pieces }).note;
  assert.match(say("photowall", 11), /six of the 11 photos in this lot, shown at true size.*photos only/);
  for (const f of ["mantel", "card", "dresser", "mag", "piano", "shadow", "bar", "garage", "kitchen", "study"]) assert.match(say(f), /at true size in the scene \(5 × 7 in\)\. You get .* only\. .*n't included\.$/, f);
});
