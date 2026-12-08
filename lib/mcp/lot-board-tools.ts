// Lot Builder board (PANEL-3), connector side: an MCP App, like the review
// panel (lib/mcp/review-panel-tools.ts, which explains how these work).
// lot_build_panel opens a board of one Lot Builder or Preview session beside
// the chat: the proposed lots as groups of photo thumbnails that Todd can
// rearrange by dragging, or by ticking pieces and choosing where they go.
//
// The board's controls call the lot_board_* tools below, which run the same
// functions as the Lot Builder page in the admin:
//   lot_board_place    move pieces into a lot, a new lot, or a pile
//                      (pull / needs a photo; in a Preview also pool / discard)
//   lot_board_lot      rename a proposed lot, set its price, or break it up
//   lot_board_unlock   let Claude decide pieces again
// Each answers with the session as it now stands, so the board redraws.
//
// It does NOT build lots, send pulls, pool, discard or apply a preview: those
// are the steps that turn the sort into drafts, and they stay on the Lot
// Builder page behind Todd's own sign-in. As with the review panel, the
// lot_board_* tools are marked visibility ["app"], which the host enforces,
// not this server; marking a pile here changes nothing outside the session
// until Todd acts on the page.
//
// The board's HTML is built from docs/mcp-ui/lot-board into
// lib/mcp/ui/lot-board-html.ts (see docs/mcp-ui/draft-review/README.md).

import { argNum, argStr, panelResult, type ResourceDef, type ToolDef } from "./protocol";
import { MCP_APP_MIME } from "./review-panel-tools";
import { lotBoardData, type LotBoardData } from "@/lib/listings/lot-board";
import { dissolveLot, editLot, lotBuildReady, placePieces, unlockPieces } from "@/lib/listings/lot-build";
import { MODE_VERDICTS, type Verdict } from "@/lib/listings/lot-build-plan";
import { LOT_BOARD_HTML } from "./ui/lot-board-html";

export const LOT_BOARD_URI = "ui://fia/lot-board";
const PANEL_ONLY = { ui: { visibility: ["app"] } };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const pieces = (v: unknown): number[] => (Array.isArray(v) ? v.map(Number).filter((n) => Number.isInteger(n) && n >= 1).slice(0, 400) : []);
function buildId(a: Record<string, unknown>): string {
  const id = argStr(a, "build_id", 40) ?? "";
  if (!UUID.test(id)) throw new Error("build_id must be a session id");
  return id;
}

function summaryText(d: LotBoardData): string {
  const b = d.build;
  if (!b) {
    if (!d.sessions.length) return "No Lot Builder or Preview sessions are open.";
    return `${d.sessions.length} sessions are open; the board asks Todd which one. If the Claude app didn't draw the board, ask him.\n` + d.sessions.map((s) => `- ${s.id} | ${s.name} | ${s.mode === "preview" ? "Preview" : "Lot Builder"} | ${s.sorting} pieces sorting`).join("\n");
  }
  const unplaced = b.pieces.filter((p) => p.lotNo == null && (p.verdict ?? "lot") === "lot").length;
  const pile = (v: Verdict) => b.pieces.filter((p) => p.verdict === v).length;
  const lots = b.lots.filter((l) => l.status === "proposed").map((l) => `- lot ${l.no} | ${l.name} | ${l.pieces.length} pieces | est. $${l.estTotal.toFixed(2)}${l.suggestedPrice ? ` | suggested $${l.suggestedPrice.toFixed(2)}` : ""}`);
  return [
    `${b.mode === "preview" ? "Preview" : "Lot Builder"} session "${b.name}" (${b.id}): ${b.pieces.length} pieces still sorting, ${unplaced} not in a lot, ${pile("pull")} to pull, ${pile("need_photo")} needing a photo${b.mode === "preview" ? `, ${pile("pool")} for the pool, ${pile("discard")} to discard` : ""}.`,
    "If the Claude app drew the board, Todd can see and rearrange it there; not every kind of chat draws it, so don't tell him it is open. Ask him whether he sees it. Pieces he moves are locked as his choice: read the session again with lot_build_get before planning further.",
    ...lots,
  ].join("\n");
}

async function board(id: string, site: string) {
  const data = await lotBoardData(id);
  return panelResult("Done.", { ...data, site });
}

export function lotBoardTools(who: string, site: string): ToolDef[] {
  const by = `${who} (lot board)`;
  return [
    {
      name: "lot_build_panel",
      title: "Show a Lot Builder session as a board",
      description:
        "Opens the Lot Builder board beside the chat: one Lot Builder or Preview session with its proposed lots as groups of photo thumbnails, plus the pieces not in a lot, to pull, or needing a photo. Call it when Todd asks to see or rearrange the lots, and again after you change the plan so he sees it. On the board Todd can move pieces between lots and piles, rename a lot, set its price, or break it up; pieces he moves are locked as his choice, so read the session again with lot_build_get before planning further. Nothing is built from the board: Todd builds lots, sends pulls and applies previews on the Lot Builder page. Leave build_id out when only one session is open. You get back a short summary.",
      inputSchema: { type: "object", properties: { build_id: { type: "string", description: "Session id from lot_build_list" } } },
      meta: { ui: { resourceUri: LOT_BOARD_URI }, "ui/resourceUri": LOT_BOARD_URI },
      run: async (a) => {
        const id = argStr(a, "build_id", 40);
        if (id && !UUID.test(id)) throw new Error("build_id must be a session id from lot_build_list");
        const data = await lotBoardData(id);
        return panelResult(summaryText(data), { ...data, site });
      },
    },
    {
      name: "lot_board_place",
      title: "Move pieces (Lot Builder board)",
      readOnly: false,
      description:
        "Used by the Lot Builder board when Todd moves pieces: into a lot (lot_no), into a new lot (new_lot = its name), onto a pile (verdict), or out of their lot (none of those). Locks them as his choice. Not for Claude to call: propose lots with lot_build_plan.",
      inputSchema: {
        type: "object",
        required: ["build_id", "pieces"],
        properties: {
          build_id: { type: "string" },
          pieces: { type: "array", items: { type: "number" }, maxItems: 400 },
          lot_no: { type: "number" },
          new_lot: { type: "string" },
          verdict: { type: "string", enum: ["pull", "need_photo", "pool", "discard"] },
          note: { type: "string" },
        },
      },
      meta: PANEL_ONLY,
      run: async (a) => {
        if (!(await lotBuildReady())) throw new Error("The Lot Builder isn't set up yet (run the migration).");
        const id = buildId(a);
        const list = pieces(a.pieces);
        const verdict = a.verdict === "pull" || a.verdict === "need_photo" || a.verdict === "pool" || a.verdict === "discard" ? (a.verdict as Verdict) : null;
        if (verdict) {
          const mode = (await lotBoardData(id)).build?.mode ?? "lots";
          if (!MODE_VERDICTS[mode].includes(verdict)) throw new Error("That pile is only for Preview sessions.");
        }
        const lotNo = a.lot_no == null || a.lot_no === "" ? null : argNum(a, "lot_no", null, 1, 100000);
        await placePieces(id, list, { lotNo: lotNo == null ? null : Math.round(lotNo), newLot: argStr(a, "new_lot", 120), verdict, note: argStr(a, "note", 400) }, by);
        return board(id, site);
      },
    },
    {
      name: "lot_board_lot",
      title: "Edit or break up a lot (Lot Builder board)",
      readOnly: false,
      description:
        "Used by the Lot Builder board when Todd renames a proposed lot, sets its suggested price, or breaks it up (dissolve: its pieces wait unplaced and its number is retired). Not for Claude to call: use lot_build_plan.",
      inputSchema: {
        type: "object",
        required: ["build_id", "no"],
        properties: {
          build_id: { type: "string" },
          no: { type: "number" },
          name: { type: "string" },
          suggested_price: { type: ["number", "null"] },
          dissolve: { type: "boolean" },
        },
      },
      meta: PANEL_ONLY,
      run: async (a) => {
        if (!(await lotBuildReady())) throw new Error("The Lot Builder isn't set up yet (run the migration).");
        const id = buildId(a);
        const no = Math.round(argNum(a, "no", null, 1, 100000) ?? 0);
        if (!no) throw new Error("Which lot?");
        if (a.dissolve === true) {
          await dissolveLot(id, no);
        } else {
          const price = a.suggested_price == null || a.suggested_price === "" ? null : Number(a.suggested_price);
          await editLot(id, no, {
            name: argStr(a, "name", 120),
            ...("suggested_price" in a ? { suggestedPrice: price != null && Number.isFinite(price) && price > 0 ? Math.round(price * 100) / 100 : null } : {}),
          });
        }
        return board(id, site);
      },
    },
    {
      name: "lot_board_unlock",
      title: "Let Claude decide pieces again (Lot Builder board)",
      readOnly: false,
      description: "Used by the Lot Builder board when Todd unlocks pieces he placed, so Claude's next plan may move them. Not for Claude to call.",
      inputSchema: {
        type: "object",
        required: ["build_id", "pieces"],
        properties: { build_id: { type: "string" }, pieces: { type: "array", items: { type: "number" }, maxItems: 400 } },
      },
      meta: PANEL_ONLY,
      run: async (a) => {
        if (!(await lotBuildReady())) throw new Error("The Lot Builder isn't set up yet (run the migration).");
        const id = buildId(a);
        await unlockPieces(id, pieces(a.pieces));
        return board(id, site);
      },
    },
  ];
}

export function lotBoardResources(photoOrigins: string[]): ResourceDef[] {
  return [
    {
      uri: LOT_BOARD_URI,
      name: "Lot Builder board",
      description: "Interactive view for lot_build_panel",
      mimeType: MCP_APP_MIME,
      meta: { ui: { csp: { resourceDomains: photoOrigins }, prefersBorder: true } },
      read: async () => LOT_BOARD_HTML,
    },
  ];
}
