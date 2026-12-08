// Lot Builder board (PANEL-3): the data behind the board the FIA connector
// opens beside a Claude chat (lib/mcp/lot-board-tools.ts). It is a lighter
// view of one Lot Builder or Preview session (lib/listings/lot-build.ts): the
// pieces still being sorted, with their front photos, and the lots proposed so
// far. Read-only here; moving pieces and editing lots go through the same
// functions the Lot Builder page uses (placePieces, editLot, dissolveLot,
// unlockPieces). Building lots, sending pulls, pooling, discarding and
// applying a preview are not offered: those stay on the page in the admin.

import { listBuilds, loadBuild, lotBuildReady, type Build } from "./lot-build";
import { LOT_MAX_PIECES, MODE_VERDICTS, type Mode, type Verdict } from "./lot-build-plan";

const cut = (s: string | null, max: number) => (s == null ? null : s.length > max ? s.slice(0, max - 1) + "…" : s);

export type BoardPiece = {
  n: number;
  what: string | null;
  est: number | null;
  verdict: Verdict | null;
  reason: string | null;
  photoRequest: string | null;
  lotNo: number | null;
  /** Todd placed it; Claude's later passes leave it alone. */
  locked: boolean;
  needsLook: boolean;
  front: string | null;
  back: string | null;
};
export type BoardLot = {
  no: number;
  name: string;
  reason: string | null;
  suggestedPrice: number | null;
  status: string;
  pieces: number[];
  estTotal: number;
  lotDraftId: string | null;
};
export type BoardSession = { id: string; name: string; kind: string | null; mode: Mode; sorting: number; lots: number };
export type LotBoard = {
  id: string;
  name: string;
  kind: string | null;
  mode: Mode;
  planNote: string | null;
  /** The piles a piece can be put in for this kind of session. */
  verdicts: readonly Verdict[];
  maxPerLot: number;
  /** Pieces still being sorted (the only ones that can move). */
  pieces: BoardPiece[];
  lots: BoardLot[];
  /** Pieces no longer on the board: built into lots, sent as singles, pooled, discarded. */
  done: { inLots: number; pulled: number; pooled: number; discarded: number };
};
export type LotBoardData = { sessions: BoardSession[]; build: LotBoard | null };

export function boardOf(b: Build): LotBoard {
  const count = (state: string) => b.pieces.filter((p) => p.state === state).length;
  return {
    id: b.id,
    name: b.name,
    kind: b.kind,
    mode: b.mode,
    planNote: cut(b.planNote, 600),
    verdicts: MODE_VERDICTS[b.mode],
    maxPerLot: LOT_MAX_PIECES,
    pieces: b.pieces
      .filter((p) => p.state === "sorting")
      .map((p) => ({
        n: p.n,
        what: cut(p.identification, 160),
        est: p.estValue,
        verdict: p.verdict,
        reason: cut(p.reason, 200),
        photoRequest: cut(p.photoRequest, 200),
        lotNo: p.lotNo,
        locked: p.locked,
        needsLook: p.needsLook,
        front: p.front,
        back: p.back,
      })),
    lots: b.lots.map((l) => ({
      no: l.no,
      name: l.name,
      reason: cut(l.reason, 300),
      suggestedPrice: l.suggestedPrice,
      status: l.status,
      pieces: l.pieces,
      estTotal: l.estTotal,
      lotDraftId: l.lotDraftId,
    })),
    done: { inLots: count("in_lot"), pulled: count("pulled"), pooled: count("pooled"), discarded: count("discarded") },
  };
}

/** The open sessions, and one of them in full: the one asked for, or the only
 *  open one. With several open and none asked for, `build` is null and the
 *  board offers the list. */
export async function lotBoardData(buildId: string | null): Promise<LotBoardData> {
  if (!(await lotBuildReady())) throw new Error("The Lot Builder isn't set up yet (run the migration).");
  const open = await listBuilds();
  const sessions: BoardSession[] = open.map((s) => ({ id: s.id, name: s.name, kind: s.kind, mode: s.mode, sorting: s.sorting, lots: s.lots }));
  const pick = buildId ?? (sessions.length === 1 ? sessions[0].id : null);
  return { sessions, build: pick ? boardOf(await loadBuild(pick)) : null };
}
