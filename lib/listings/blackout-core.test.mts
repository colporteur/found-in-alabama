// npx tsx --test lib/listings/blackout-core.test.mts
import { test } from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { burnLines, cleanLines, coverOutOfDate, unturnLine } from "./blackout-core";

const W = 400;
const H = 200;
// Every pixel red, so anything black came from a line.
const photo = (exif?: number) => {
  const p = sharp({ create: { width: W, height: H, channels: 3, background: "#ff0000" } }).jpeg({ quality: 95 });
  return (exif ? p.withMetadata({ orientation: exif }) : p).toBuffer();
};
async function reader(buf: Buffer) {
  const { data, info } = await sharp(buf).raw().toBuffer({ resolveWithObject: true });
  return { w: info.width, h: info.height, red: (x: number, y: number) => data[(Math.round(y) * info.width + Math.round(x)) * info.channels] };
}

test("a line is solid black between its points and nowhere else", async () => {
  const { plain, turned } = await burnLines(await photo(), [{ x1: 0.25, y1: 0.5, x2: 0.75, y2: 0.5, t: 0.05 }], 0);
  assert.equal(turned, null);
  const r = await reader(plain);
  assert.deepEqual([r.w, r.h], [W, H]);
  for (let x = 100; x <= 300; x += 10) for (const y of [93, 100, 107]) assert.ok(r.red(x, y) < 12, `${x},${y}`);
  for (const [x, y] of [[100, 70], [60, 100], [340, 100], [200, 130]]) assert.ok(r.red(x, y) > 230, `${x},${y}`);
});

test("on a turned photo the line lands where it was drawn, on both copies", async () => {
  for (const rot of [90, 180, 270]) {
    const line = { x1: 0.2, y1: 0.1, x2: 0.2, y2: 0.4, t: 0.04 };
    const { plain, turned } = await burnLines(await photo(), [line], rot);
    const t = await reader(turned!);
    assert.deepEqual([t.w, t.h], rot === 180 ? [W, H] : [H, W]);
    assert.ok(t.red(0.2 * t.w, 0.25 * t.h) < 12, `turned ${rot}`);
    assert.ok(t.red(0.8 * t.w, 0.75 * t.h) > 230, `clear side ${rot}`);
    // Turning the unturned copy again (what ↺ / ↻ does) gives the same place.
    const again = await reader(await sharp(plain).rotate(rot).toBuffer());
    assert.ok(again.red(0.2 * again.w, 0.25 * again.h) < 12, `re-turned ${rot}`);
  }
});

test("a camera photo stored sideways is covered where the browser showed it", async () => {
  const { plain } = await burnLines(await photo(6), [{ x1: 0.1, y1: 0.1, x2: 0.9, y2: 0.1, t: 0.05 }], 0);
  const r = await reader(plain);
  assert.deepEqual([r.w, r.h], [H, W]);
  assert.ok(r.red(0.5 * r.w, 0.1 * r.h) < 12);
  assert.ok(r.red(0.5 * r.w, 0.5 * r.h) > 230);
});

test("lines at the edges, and one spot clicked twice, still cover", async () => {
  const { plain } = await burnLines(await photo(), [{ x1: 0, y1: 0, x2: 1, y2: 0, t: 0.05 }, { x1: 0.5, y1: 0.5, x2: 0.5, y2: 0.5, t: 0.1 }], 0);
  const r = await reader(plain);
  assert.ok(r.red(0, 0) < 12 && r.red(W - 1, 0) < 12 && r.red(200, 100) < 12 && r.red(212, 100) < 12);
});

test("unturnLine undoes each turn", () => {
  const l = { x1: 0, y1: 0, x2: 1, y2: 0, t: 0.1 };
  assert.deepEqual(unturnLine(l, 0), l);
  // The top edge of a photo turned right is the left edge of the unturned one.
  assert.deepEqual(unturnLine(l, 90), { x1: 0, y1: 1, x2: 0, y2: 0, t: 0.1 });
  assert.deepEqual(unturnLine(l, 270), { x1: 1, y1: 0, x2: 1, y2: 1, t: 0.1 });
});

test("cleanLines refuses a bad line instead of dropping it", () => {
  const ok = { x1: 0.1, y1: 0.1, x2: 2, y2: -1, t: 0.04 };
  assert.deepEqual(cleanLines([ok]), [{ x1: 0.1, y1: 0.1, x2: 1, y2: 0, t: 0.04 }]);
  for (const bad of [null, [], [ok, { ...ok, x1: null }], [{ ...ok, t: 0 }], [{ ...ok, y2: "0.5" }], Array(201).fill(ok)]) assert.throws(() => cleanLines(bad));
});

test("a cover older than a blackout is out of date; a newer one isn't", () => {
  const t = (n: number) => (1_797_000_000_000 + n).toString(36);
  const cover = (n: number, b: number | null = null) => ({ role: "cover", url: `https://p/drafts/a/cover/${t(n)}-x.jpg`, blackoutUrl: b == null ? null : `https://p/drafts/a/cover/blackout/${t(b)}-x.jpg` });
  const front = (n: number | null) => ({ role: "front", url: "https://p/x.jpg", blackoutUrl: n == null ? null : `https://p/drafts/a/blackout/${t(n)}-x.jpg` });
  assert.equal(coverOutOfDate([cover(5), front(9)]), true);
  assert.equal(coverOutOfDate([cover(9), front(5)]), false);
  assert.equal(coverOutOfDate([cover(5, 12), front(9)]), false);
  assert.equal(coverOutOfDate([cover(5), front(null)]), false);
  assert.equal(coverOutOfDate([front(9)]), false);
});
