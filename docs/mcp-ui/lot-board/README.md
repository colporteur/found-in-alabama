# Lot Builder board (PANEL-3)

A board the FIA connector opens beside a Claude chat, showing one Lot Builder or
Preview session: each proposed lot, and each pile, as a box of numbered photo
thumbnails. Added 2026-11-25. It is an MCP App like the draft review panel; see
`docs/mcp-ui/draft-review/README.md` for how these work and how to rebuild one.

## What it does

- Claude calls `lot_build_panel` (for example when Todd says "show me the lot board").
  With one session open it shows that one; with several, a picker at the top.
- Boxes: each proposed lot, "Not in a lot yet", "Pull: sell alone" ("Own listing" in a
  Preview), "Needs another photo", and in a Preview "Lot pool" and "Discard". Built
  lots are listed at the bottom with a link to their draft.
- **Moving pieces:** drag a thumbnail onto a box, or click pieces to select them and
  pick a destination in the bar at the top (with an optional note for a pile). A move
  is saved at once and locks the pieces as Todd's choice, exactly as on the Lot
  Builder page. Dropping on "start a new lot" makes a lot called "New lot" to rename.
- **Rename or price** a proposed lot. **Break up** a lot (click twice): its pieces go
  back to "Not in a lot yet" and its number is retired.
- **Let Claude decide again** unlocks selected pieces Todd placed.
- **Double-click** a piece to see it large (front and back).
- **Ask Claude to look again** posts a message asking Claude to re-read the session and
  place what's still loose, leaving Todd's choices alone.
- **Open in FIA to build** opens the session's Lot Builder page.

## What it does not do

It does not build lots, send pulls as singles, pool, discard, apply a preview, carry
pieces between sessions, add photos, or mark backs. Those stay on the Lot Builder page
in the admin, behind Todd's own sign-in, for the reason given in the draft review
README: this server can't tell a click on the board from a call Claude made. Marking a
pile on the board changes nothing outside the session until Todd acts on the page.

## Where the code is

| File | What it is |
| --- | --- |
| `lib/listings/lot-board.ts` | Trims a session (`loadBuild`) down to what the board draws. |
| `lib/mcp/lot-board-tools.ts` | `lot_build_panel`, the `lot_board_*` button tools, and the `ui://fia/lot-board` resource. |
| `lib/mcp/ui/lot-board-html.ts` | GENERATED. The whole board page as one string. |
| `docs/mcp-ui/lot-board/index.src.html`, `app.src.mjs`, `build.mjs` | The sources and their build script. |
| `app/api/mcp/route.ts` | Offers both panels on connections that have listing writing on. |

Rebuild after editing the sources (same one-time setup as the review panel):

```powershell
node docs/mcp-ui/lot-board/build.mjs
```

To remove the board, take `lotBoardTools(...)` and `lotBoardResources(...)` out of
`app/api/mcp/route.ts`. No database changes were made.

## Tested how

The page was run in headless Chrome inside a sandboxed frame against the SDK's own
host bridge, with a stand-in for FIA: selecting and moving, piles with notes, a move
the server refuses, new lot, rename and price, break up, unlock, enlarge, links, the
chat message, switching sessions and Preview piles. Dragging was tested by sending the
drag events to the page directly, because the test browser can't perform a real drag
inside a sandboxed frame; a real mouse drag had not been tried when this was written.
If dragging doesn't work in the Claude app, selecting and using the bar does the same.
The board had not been run against a real session when this was written.
