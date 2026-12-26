# Scene photos (SCENE-1)

An extra photo, shown last, on Todd's own sites showing the real scan on an easel, on a wall or in a frame, at true size. Made ahead of time by plain code: no AI, no cost per item, nothing rendered while a buyer waits.

## Turning it off
`/admin/scenes`, **Show scene photos to buyers**. Off removes them from all three sites at once; the photos are kept. **Make photos for new listings** stops the hourly job. Each scene also has its own switch, and any one photo can be hidden. Both main switches start off.

To remove it completely: revert the PR, then `DROP TABLE scene_photos, scene_photos_older;` and delete the `scenes/` folder in the R2 bucket. Nothing else refers to them.

## Rules
- Own sites only (FIA, TES, R&R). Scene photos are never added to a draft's photos, so they can't reach Nifty, eBay or any other marketplace. They are also left out of the page's structured data and social preview, which keep the plain scan.
- The scene is the last photo, after the front, back and every other real photo (Todd, Dec 25).
- The piece is resized and put in perspective. Its colors are never changed. A mat covers 1/8 in of each edge of an ad and 1/16 in of a postcard, as a real mat does, and the easel's lip covers about 1/8 in of a card's bottom edge.
- A wall of six is only made for a postcard lot of six or more, and every card in it is in the lot.
- "True size" is only said of a measured or recorded size. If it isn't certain, the listing is *held* and gets no scene. Older postcards are the one exception, and their wording says so (below).

## Where true size comes from (`size.ts`, `find-piece.ts`)
| Scan | How |
|---|---|
| Scanroom / one-item crop | The recorded `[WxHin]` size, checked against the picture's shape. Swapped numbers on a turned photo are put right. 300 dpi. |
| Document-scanner postcard sheet, 3543 × 2362 | Always 150 × 100 mm at 600 dpi. The card's edges are found on the white backing, and the result must be a real postcard size. |
| Anything else | Held. If the document scanner gets another setting, add it to `KNOWN_SHEETS`. |

Scale from there is `scene pixels = inches × pixels per inch of the plane at that spot`. The scan's own resolution only affects sharpness.

## More scenes (Dec 25, 2026)
| Family | For | Pictures |
|---|---|---|
| `mantel` | Christmas cards and Christmas postcards | 1, to 7.2 × 7.4 in |
| `card` | greeting cards | 1 ledge, to 7.2 × 7.6 in; bigger ones use `mag` |
| `dresser` | single photos | openings 5 × 7, 7 × 9, 10 × 12, tall and wide; bigger ones use `ad` |
| `photowall` | photo lots of 6+ whose photos kept their recorded size | the `wall6` pictures |
| `mag` | magazines and newspapers | 1 large ledge, to 13.2 × 16.6 in |
| `piano` | sheet music (not songbooks) | 1, to 11.6 × 14.6 in |
| `bar`, `garage`, `kitchen` | ads, by words in the title | 11 × 14 (tall, wide), 12 × 16, 14 × 17; otherwise the plain `ad` frame |
| `study` | maps and Alabama paper | as above |
| `shadow` | wartime letters and covers | 9 × 12 wide, 11 × 14 tall |

`chooseFamilies` lists the scenes that make sense, best first, and `pickFrom` takes the first with a picture that suits the size. A setting that would leave more than 2.4 in of mat gives way to the plain frame.

**Real edges (`trim.ts`).** Scanroom crops keep a thin rim of scanner bed or backing. It is trimmed (never the piece itself) and the size corrected. A piece standing in the open is held if it isn't a clean rectangle: cut to shape, torn, or with a tab or tail past its edge. Sizes with a "+" and pieces as wide as the scanner are held, because the scan may not show the whole piece.

**Versions.** `SCENES_VERSION` is for scans, `OLDER_VERSION` for older postcards, so adding scenes doesn't redo thousands of older cards.

## Older postcards (`older.ts`)
Postcards listed before FIA kept the scans only have eBay's copy of the photo: the picture on a white 1600 px square. Their photos are kept in `scene_photos_older` by eBay number, and have their own switch. The white is trimmed, then:

| What's left | Size used | Buyers read |
|---|---|---|
| The whole scanner sheet (3:2, backing showing) | Measured, as above | true size |
| Just the card, and the listing gives a size that matches its shape | That size | the size given in the listing |
| Shape 1.505 to 1.64 | Standard, 5.5 × 3.5 in | standard postcard size, about 5.5 × 3.5 in |
| Shape 1.37 to 1.505 | Continental, 5.8 × 4.1 in | continental postcard size, about 5.8 × 4.1 in |

From 1.505 to 1.535 the listing's word "continental" decides. Elsewhere the photo's shape beats the word, because many standard cards are described as continental. Held: other shapes, a given size that doesn't match the photo, "oversized", "jumbo" or "mini" with no size, folders and booklets, photos with scanner bed along an edge, and photos that aren't flat scans. A changed photo, title or description is looked at again.

## A scene
Three files in `lib/scenes/plates`: `<id>.jpg`, `<id>.json` and, if something stands in front of the piece, `<id>.front.png`. The format is `types.ts`. The heart of it is the **plane**: a flat rectangle of known size in inches, and where its four corners fall in the picture (top left, top right, bottom right, bottom left). Those four points carry both the perspective and the scale. **Slots** say where pieces go on the plane and the largest that fit.

| Family | Shapes | Fits | Chosen for |
|---|---|---|---|
| `easel` | wide, tall | cards to 6.4 × 4.6 in | a single postcard, by its orientation |
| `wall6` | cards-wide and cards-tall (frames shaped like the cards); wide (3 × 2) and tall (2 × 3) with square frames | six cards to 6.3 × 4.5 in; square frames to 6.1 in either way up | postcard lots of 6+: card-shaped frames when all six lie the same way, else square |
| `ad` | openings 5 × 7, 7 × 9, 8 × 10, 9 × 12, 11 × 14, 12 × 16, 14 × 17, 16 × 20, 5 × 12, 5 × 16, 9 × 16; each tall and wide | anything leaving a 1 in mat | Print Ads, Advertising Ephemera, Automotive Advertising; the frame whose mat comes closest to 1½ in all round |

`choose.ts` holds the rules, including the title words that rule a piece out (brochure, folder, catalog, sewing pattern…).

## Adding or changing scenes
**Rendered:** `scripts/scenes/render_scenes.py` models everything in inches in Blender and writes all three files. `pip install bpy` (Python 3.13), then `python scripts/scenes/render_scenes.py lib/scenes/plates [scene-id]`. Add `--draft` for a quick look.

**Photographed:**
1. Tripod, soft window light, no flash, camera level with the middle of the spot. Lock focus and exposure.
2. Take one picture with a sheet of letter paper (8.5 × 11 in) flat exactly where the piece will go, and one with it removed. For a frame, put a blank white mat board in it with no glass.
3. Read the paper's four corners in pixels off the first picture. That is the plane: `"inches": [11, 8.5]` and the four corners.
4. Save the empty picture and the JSON with `"origin": "photo"`.

Then raise `SCENES_VERSION` in `build.ts` so existing photos are remade, and run `npx tsx --test lib/scenes/scenes.test.mts`.

A new family also needs a line in `FAMILIES` and `RULES` (`choose.ts`) and its wording (`wording.ts`). Planned next: small matted frame, bookshelf easel, holiday mantel; dresser frame and family wall for old photos; bar, garage and kitchen for ads; picture ledge and piano for magazines and sheet music; study wall for Alabama maps; shadow box for wartime letters.

## Files
`build.ts` makes them (hourly `/api/cron/scenes`, or **Make some now**), `view.ts` gives a product page its photo, `compose.ts` is the image work, `library.ts` loads scenes, `settings.ts` the switches. Table: `scene_photos` (migration 0078).
