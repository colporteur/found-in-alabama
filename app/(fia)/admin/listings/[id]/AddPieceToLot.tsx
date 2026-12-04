"use client";

// On an open lot's page: add a piece straight from photos (no trip through
// the Scans page). Each piece is its own little draft (so "which back goes
// with which front" and the cover collage work as for any lot); adding them
// closes the lot and sends it to Claude to rewrite for all its pieces.
// Built for a LISTED lot reopened to add something left out
// (lib/listings/reopen.ts), and works for any open lot.

import { useState } from "react";
import { useRouter } from "next/navigation";
import { downsize, sha256 } from "../photoPrep";

type Pic = { id: string; file: File; preview: string };
type Piece = { id: string; pics: Pic[]; hint: string };

const newPiece = (): Piece => ({ id: crypto.randomUUID(), pics: [], hint: "" });

export function AddPieceToLot({ lotId, bin, pieces, live }: { lotId: string; bin: string | null; pieces: number; live: boolean }) {
  const router = useRouter();
  const [list, setList] = useState<Piece[]>([newPiece()]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const patch = (id: string, f: (p: Piece) => Piece) => setList((l) => l.map((p) => (p.id === id ? f(p) : p)));
  function addFiles(id: string, files: FileList | null) {
    if (!files) return;
    const next = Array.from(files)
      .filter((f) => f.type.startsWith("image/"))
      .map((file) => ({ id: crypto.randomUUID(), file, preview: URL.createObjectURL(file) }));
    patch(id, (p) => ({ ...p, pics: [...p.pics, ...next].slice(0, 12) }));
  }

  const ready = list.filter((p) => p.pics.length > 0);

  async function submit() {
    if (!ready.length) return setMsg("Add at least one photo of the new piece.");
    setBusy(true);
    try {
      const ids: string[] = [];
      for (const [k, piece] of ready.entries()) {
        const label = ready.length > 1 ? `Piece ${k + 1}: ` : "";
        setMsg(`${label}preparing photos…`);
        const prepared = [];
        for (const p of piece.pics) {
          const blob = await downsize(p.file);
          prepared.push({ blob, sha: await sha256(blob), name: p.file.name });
        }
        const res = await fetch("/api/admin/listings/intake", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            source: "manual",
            uploadMode: "proxy",
            titleHint: piece.hint || "Added piece",
            binSku: bin ?? "",
            quantity: 1,
            facts: { mode: "ai", addedToLot: lotId },
            photos: prepared.map((p, i) => ({
              name: p.name,
              sha256: p.sha,
              bytes: p.blob.size,
              contentType: "image/jpeg",
              // First photo is the piece's front (it goes on the cover).
              role: i === 0 ? "front" : prepared.length === 2 ? "back" : null,
            })),
          }),
        });
        const out = (await res.json().catch(() => ({}))) as { draftId?: string; uploads?: { position: number; url: string }[]; error?: string };
        if (!res.ok || !out.draftId) throw new Error(out.error ?? `HTTP ${res.status}`);
        const uploads = out.uploads ?? [];
        for (let i = 0; i < uploads.length; i++) {
          setMsg(`${label}uploading photo ${i + 1} of ${uploads.length}…`);
          const u = uploads[i];
          const r = await fetch(u.url, { method: "POST", headers: { "Content-Type": "image/jpeg" }, body: prepared[u.position - 1].blob });
          if (!r.ok) throw new Error(`Photo ${u.position}: HTTP ${r.status}`);
        }
        const done = await fetch(`/api/admin/listings/${out.draftId}/complete`, { method: "POST" });
        if (!done.ok) throw new Error(`Couldn't confirm the upload (HTTP ${done.status})`);
        ids.push(out.draftId);
      }
      setMsg("Adding to the lot and rebuilding the cover…");
      const add = await fetch(`/api/admin/listings/${lotId}/lot`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "add", draftIds: ids }),
      });
      const added = await add.json().catch(() => ({}));
      if (!add.ok || added.ok === false) throw new Error(added.error ?? `HTTP ${add.status}`);
      setMsg(null);
      router.refresh();
    } catch (err) {
      setMsg(`Failed: ${(err as Error).message}`);
      setBusy(false);
    }
  }

  return (
    <div id="add-piece" className="mb-6 rounded-lg border-2 border-teal-700 bg-teal-50 p-4 text-sm text-teal-900">
      <p className="font-bold">Add what you left out</p>
      <p className="mt-1">
        Photos of the new piece only; the {pieces} already in the lot keep their photos. First photo = its front (it joins the cover).
        {live ? " The listing stays live as it is until you approve the rewrite." : ""}
      </p>
      {list.map((piece, k) => (
        <div key={piece.id} className="mt-3 rounded border border-teal-700/40 bg-white p-3">
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-block cursor-pointer rounded border border-teal-700 px-3 py-1.5 hover:bg-teal-100">
              {piece.pics.length ? "More photos" : list.length > 1 ? `Photos of piece ${k + 1}` : "Choose photos"}
              <input type="file" accept="image/*" multiple className="hidden" onChange={(e) => { addFiles(piece.id, e.target.files); e.target.value = ""; }} />
            </label>
            <input
              className="min-w-[14rem] flex-1 rounded border border-teal-700/40 px-2 py-1"
              placeholder="What is it? (optional)"
              value={piece.hint}
              onChange={(e) => patch(piece.id, (p) => ({ ...p, hint: e.target.value }))}
            />
            {list.length > 1 && (
              <button type="button" className="text-red-800 underline" onClick={() => setList((l) => l.filter((p) => p.id !== piece.id))}>
                remove
              </button>
            )}
          </div>
          {piece.pics.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-2">
              {piece.pics.map((p, i) => (
                <div key={p.id} className="w-24 text-center text-xs">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.preview} alt="" className="h-24 w-24 bg-teal-900/5 object-contain" />
                  <span>{i === 0 ? "front" : `photo ${i + 1}`}</span>{" "}
                  {i > 0 && (
                    <button type="button" className="underline" title="Make this the front" onClick={() => patch(piece.id, (x) => ({ ...x, pics: [p, ...x.pics.filter((y) => y.id !== p.id)] }))}>
                      ↑
                    </button>
                  )}{" "}
                  <button type="button" className="text-red-800" title="Remove this photo" onClick={() => patch(piece.id, (x) => ({ ...x, pics: x.pics.filter((y) => y.id !== p.id) }))}>
                    ×
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      ))}
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button type="button" onClick={submit} disabled={busy || !ready.length} className="rounded bg-teal-700 px-4 py-2 font-medium text-white hover:bg-teal-800 disabled:opacity-40">
          {busy ? "Working…" : `Add ${ready.length > 1 ? `${ready.length} pieces` : "to the lot"} and send to Claude`}
        </button>
        <button type="button" disabled={busy} onClick={() => setList((l) => [...l, newPiece()])} className="underline disabled:opacity-40">
          + another piece
        </button>
        {msg && <span>{msg}</span>}
      </div>
    </div>
  );
}
