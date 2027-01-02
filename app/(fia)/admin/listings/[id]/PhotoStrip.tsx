"use client";

// The draft's photos with ↺ / ↻ buttons. Turning a photo saves a rotated
// copy (the first upload is kept), so the writer, Claude, Nifty and every
// venue get it the right way up. "Make a cover" tiles the ticked photos into
// one square collage (lib/listings/cover.ts) and makes it photo 1. Clicking a
// photo opens the blackout tool (BlackoutEditor) while photos can change, and
// the full-size photo after that. Drag a photo (or use its arrows) to change
// the order; ✕ takes one off, and "Put back" returns it.

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { DraftPhoto } from "@/lib/listings/drafts";
import type { RemovedPhoto } from "@/lib/listings/photo-order";
import { BlackoutEditor } from "./BlackoutEditor";

export function PhotoStrip({
  id,
  photos,
  canRotate,
  coverStale,
  removed = [],
}: {
  id: string;
  photos: DraftPhoto[];
  canRotate: boolean;
  coverStale: boolean;
  /** Photos taken off, newest first. */
  removed?: RemovedPhoto[];
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<number | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [ticked, setTicked] = useState<Set<number>>(new Set());
  const [making, setMaking] = useState(false);
  const [editing, setEditing] = useState<DraftPhoto | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const isOurCover = (p: DraftPhoto) => p.role === "cover" && /\/cover\//.test(p.url);

  // Order, remove, put back. The strip shows the new order at once; the
  // buttons wait until the saved photos are back, so none acts on an old number.
  const [saving, setSaving] = useState(false);
  const [refreshing, startRefresh] = useTransition();
  const [order, setOrder] = useState<string[] | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  useEffect(() => setOrder(null), [photos]);
  const locked = saving || refreshing;
  const canMove = canRotate && !picking && !locked && busy === null;
  const listed = photos.filter((p) => p.position < 1000);
  const shown = order
    ? [...order.map((x) => listed.find((p) => p.id === x)).filter((p): p is DraftPhoto => !!p), ...photos.filter((p) => p.position >= 1000)]
    : photos;

  async function arrange(body: { action: "order"; ids: string[] } | { action: "remove" | "restore"; id: string }, done: string) {
    setSaving(true);
    setMsg(null);
    setNote(null);
    try {
      const res = await fetch(`/api/admin/listings/${id}/photo/arrange`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok || out.ok === false) throw new Error(out.error ?? `HTTP ${res.status}`);
      setNote(done);
      startRefresh(() => router.refresh());
    } catch (err) {
      setOrder(null);
      setMsg((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  /** Put a photo at place `to` (0 = first) among the listed ones. */
  function move(photoId: string, to: number) {
    const ids = listed.map((p) => p.id);
    const from = ids.indexOf(photoId);
    if (!canMove || from < 0 || to < 0 || to >= ids.length || to === from) return;
    ids.splice(to, 0, ids.splice(from, 1)[0]);
    setOrder(ids);
    void arrange({ action: "order", ids }, "Photo order saved.");
  }

  function startCover() {
    // Start from the fronts (the usual lot cover); Todd changes the ticks.
    const fronts = photos.filter((p) => p.uploaded && p.role === "front").map((p) => p.position);
    setTicked(new Set(fronts.length ? fronts : photos.filter((p) => p.uploaded && !isOurCover(p)).map((p) => p.position)));
    setPicking(true);
    setMsg(null);
  }

  async function makeCover() {
    setMaking(true);
    setMsg(null);
    try {
      const positions = photos.map((p) => p.position).filter((n) => ticked.has(n));
      const res = await fetch(`/api/admin/listings/${id}/cover`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ positions }),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok || out.ok === false) throw new Error(out.error ?? `HTTP ${res.status}`);
      setPicking(false);
      setMsg(`Cover made from ${out.tiles} photo${out.tiles === 1 ? "" : "s"} — it's photo 1 now.`);
      router.refresh();
    } catch (err) {
      setMsg((err as Error).message);
    } finally {
      setMaking(false);
    }
  }

  async function blackout(p: DraftPhoto, change: { lines: unknown[] } | { clear: true }): Promise<string | null> {
    setMsg(null);
    setNote(null);
    try {
      const res = await fetch(`/api/admin/listings/${id}/photo/blackout`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ position: p.position, url: p.url, ...change }),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok || out.ok === false) throw new Error(out.error ?? `HTTP ${res.status}`);
      setEditing(null);
      setNote(`${"clear" in change ? "Blackouts removed" : "Blackout saved"}.${out.rebuilt ? " The lot's cover and merged photos were made again to match." : ""}`);
      if (out.warning) setMsg(out.warning);
      router.refresh();
      return null;
    } catch (err) {
      return (err as Error).message;
    }
  }

  async function turn(position: number, delta: 90 | -90) {
    setBusy(position);
    setMsg(null);
    try {
      const res = await fetch(`/api/admin/listings/${id}/photo/rotate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ position, delta }),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok || out.ok === false) throw new Error(out.error ?? `HTTP ${res.status}`);
      router.refresh();
    } catch (err) {
      setMsg((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const btn = "text-base leading-none px-2 py-1 rounded border border-brand-ink/20 hover:border-brand-ink/50 disabled:opacity-40";
  return (
    <div className="mb-8">
      {coverStale && canRotate && (
        <p className="mb-3 rounded border border-orange-600 bg-orange-50 p-3 text-sm text-orange-900">
          A photo was blacked out after the cover collage was made, so the cover may still show what you covered. Use &ldquo;Make a new cover…&rdquo; before
          approving.
        </p>
      )}
      {photos.some((p) => p.uploaded) && (
        <p className="mb-2 text-sm text-brand-ink/60">
          {canRotate ? "Drag photos to change their order (photo 1 is the main one), or use the arrows. Click a photo to black out a name, number or anything else." : "Photos can't be changed here at this stage. Click one to see it full size."}
        </p>
      )}
      {canRotate && photos.some((p) => p.uploaded) && (
        <div className="flex flex-wrap items-center gap-3 mb-3 text-sm">
          {!picking ? (
            <button type="button" onClick={startCover} className="px-3 py-1.5 rounded border border-brand-ink/20 hover:border-brand-ink/50">
              {photos.some(isOurCover) ? "Make a new cover…" : "Make a cover…"}
            </button>
          ) : (
            <>
              <span className="text-brand-ink/70">Tick the photos for the cover (fronts are ticked to start).</span>
              <button
                type="button"
                onClick={makeCover}
                disabled={making || locked || !ticked.size}
                className="px-3 py-1.5 rounded bg-brand-ink text-white disabled:opacity-40"
              >
                {making ? "Making cover…" : `Make cover from ${ticked.size} photo${ticked.size === 1 ? "" : "s"}`}
              </button>
              <button type="button" onClick={() => setPicking(false)} className="underline text-brand-ink/60">
                Cancel
              </button>
            </>
          )}
        </div>
      )}
      <div className="flex gap-3 overflow-x-auto pb-3">
        {shown.map((p, i) => {
          const isListed = p.position < 1000;
          return (
          <figure
            key={p.id}
            className={`shrink-0 w-48 rounded ${dragId === p.id ? "opacity-40" : ""} ${overId === p.id && dragId && dragId !== p.id ? "ring-2 ring-brand-earth" : ""}`}
            draggable={canMove && isListed}
            onDragStart={(e) => {
              e.dataTransfer.effectAllowed = "move";
              e.dataTransfer.setData("text/plain", p.id);
              setDragId(p.id);
            }}
            onDragOver={(e) => {
              if (!dragId || !isListed) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = "move";
              if (overId !== p.id) setOverId(p.id);
            }}
            onDrop={(e) => {
              if (!dragId || !isListed) return;
              e.preventDefault();
              move(dragId, i);
              setDragId(null);
              setOverId(null);
            }}
            onDragEnd={() => {
              setDragId(null);
              setOverId(null);
            }}
          >
            <div className="w-48 h-48 bg-brand-ink/5 rounded border border-brand-ink/10 flex items-center justify-center overflow-hidden relative">
              {picking && p.uploaded && !isOurCover(p) && (
                <label className="absolute top-1 left-1 z-10 bg-white/90 rounded px-1.5 py-1 flex items-center gap-1 text-xs">
                  <input
                    type="checkbox"
                    checked={ticked.has(p.position)}
                    onChange={() =>
                      setTicked((t) => {
                        const n = new Set(t);
                        if (n.has(p.position)) n.delete(p.position);
                        else n.add(p.position);
                        return n;
                      })
                    }
                  />
                  cover
                </label>
              )}
              {p.uploaded && canRotate ? (
                <button type="button" onClick={() => setEditing(p)} disabled={locked} title="Black out part of this photo" aria-label={`Black out part of photo ${p.position}`} className="cursor-pointer">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.url} alt="" draggable={false} className={`object-contain max-w-full max-h-48 ${busy === p.position ? "opacity-40" : ""}`} />
                </button>
              ) : p.uploaded ? (
                <a href={p.url} target="_blank" rel="noreferrer">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.url} alt="" draggable={false} className={`object-contain max-w-full max-h-48 ${busy === p.position ? "opacity-40" : ""}`} />
                </a>
              ) : (
                <span className="text-xs text-brand-ink/40">not uploaded yet</span>
              )}
            </div>
            <figcaption className="text-xs text-brand-ink/60 mt-1 flex items-center gap-1">
              <span className="truncate flex-1">
                {isListed ? i + 1 : p.position}. {p.blackoutUrl ? "blacked out · " : ""}
                {p.role ?? ""} {p.name ?? ""}
                {p.rotation ? ` · turned ${p.rotation}°` : ""}
                {p.position >= 1001 ? " · kept, not listed" : ""}
              </span>
              {canRotate && p.uploaded && (
                <>
                  <button type="button" title="Turn left" aria-label="Turn left" onClick={() => turn(p.position, -90)} disabled={busy !== null || locked} className={btn}>
                    ↺
                  </button>
                  <button type="button" title="Turn right" aria-label="Turn right" onClick={() => turn(p.position, 90)} disabled={busy !== null || locked} className={btn}>
                    ↻
                  </button>
                </>
              )}
            </figcaption>
            {canRotate && (
              <div className="mt-1 flex items-center gap-1 text-xs">
                {isListed && (
                  <>
                    <button type="button" title="Make this photo 1" aria-label="Move to first" onClick={() => move(p.id, 0)} disabled={!canMove || i === 0} className={btn}>
                      ⇤
                    </button>
                    <button type="button" title="Move left" aria-label="Move left" onClick={() => move(p.id, i - 1)} disabled={!canMove || i === 0} className={btn}>
                      ←
                    </button>
                    <button type="button" title="Move right" aria-label="Move right" onClick={() => move(p.id, i + 1)} disabled={!canMove || i === listed.length - 1} className={btn}>
                      →
                    </button>
                  </>
                )}
                <button
                  type="button"
                  title="Take this photo off the listing"
                  aria-label="Remove photo"
                  onClick={() => arrange({ action: "remove", id: p.id }, "Photo taken off. You can put it back below.")}
                  disabled={!canMove}
                  className={`${btn} ml-auto text-red-800`}
                >
                  ✕
                </button>
              </div>
            )}
          </figure>
          );
        })}
      </div>
      {canRotate && removed.length > 0 && (
        <details className="mb-2 text-sm">
          <summary className="cursor-pointer text-brand-ink/70">Photos taken off ({removed.length})</summary>
          <div className="mt-2 flex flex-wrap gap-3">
            {removed.map((r) => (
              <div key={r.id} className="w-24 text-center">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={r.url} alt="" loading="lazy" className="h-24 w-24 object-contain rounded border border-brand-ink/10 bg-brand-ink/5" />
                <button type="button" onClick={() => arrange({ action: "restore", id: r.id }, "Photo put back.")} disabled={!canMove} className="mt-1 text-xs underline disabled:opacity-40">
                  Put back
                </button>
              </div>
            ))}
          </div>
        </details>
      )}
      {note && <p className="text-sm text-green-800">{note}</p>}
      {msg && <p className={`text-sm ${msg.startsWith("Cover made") ? "text-green-800" : "text-red-800"}`}>{msg}</p>}
      {editing && (
        <BlackoutEditor
          key={editing.url}
          src={editing.url}
          label={`photo ${editing.position}`}
          hasBlackouts={!!editing.blackoutUrl}
          isCollage={/\/cover\//.test(editing.url)}
          onSave={(lines) => blackout(editing, { lines })}
          onRemoveAll={() => blackout(editing, { clear: true })}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}
