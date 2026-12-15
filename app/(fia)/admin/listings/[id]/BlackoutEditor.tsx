"use client";

// Blackout tool for one draft photo, like the line tool in a paint program:
// click a start point, click an end point, and a thick black line covers
// what's between. The lines here are only a drawing on top; Save sends them
// to the server, which burns them into the full-size photo
// (lib/listings/blackout-core.ts).

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

type Pt = { x: number; y: number };
type Line = { x1: number; y1: number; x2: number; y2: number; t: number };

const THICK_KEY = "fia_blackout_thickness";
const THICK_DEFAULT = 6; // % of the photo's longer side
const THICK_MIN = 0.5;
const THICK_MAX = 15;
const ZOOMS = [1, 1.5, 2, 3, 4, 6];

const clampThick = (v: number) => Math.min(THICK_MAX, Math.max(THICK_MIN, Math.round(v * 2) / 2));

export function BlackoutEditor({
  src,
  label,
  hasBlackouts,
  isCollage,
  onSave,
  onRemoveAll,
  onClose,
}: {
  src: string;
  label: string;
  hasBlackouts: boolean;
  isCollage: boolean;
  /** Lines as fractions of the photo; resolves to an error message or null. */
  onSave: (lines: Line[]) => Promise<string | null>;
  onRemoveAll: () => Promise<string | null>;
  onClose: () => void;
}) {
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [room, setRoom] = useState<{ w: number; h: number } | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [start, setStart] = useState<Pt | null>(null);
  const [hover, setHover] = useState<Pt | null>(null);
  const [thick, setThick] = useState(THICK_DEFAULT);
  const [zoom, setZoom] = useState(1);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const view = useRef<HTMLDivElement>(null);
  const down = useRef<{ p: Pt; cx: number; cy: number } | null>(null);

  useEffect(() => {
    try {
      const v = Number(localStorage.getItem(THICK_KEY));
      if (v) setThick(clampThick(v));
    } catch {
      /* the default is fine */
    }
    const measure = () => view.current && setRoom({ w: view.current.clientWidth, h: view.current.clientHeight });
    measure();
    window.addEventListener("resize", measure);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("resize", measure);
      document.body.style.overflow = overflow;
    };
  }, []);

  function changeThick(v: number) {
    const t = clampThick(v);
    setThick(t);
    try {
      localStorage.setItem(THICK_KEY, String(t));
    } catch {
      /* not remembered, still used */
    }
  }

  function close() {
    if (busy) return;
    if ((lines.length || start) && !window.confirm("Close without saving these blackout lines?")) return;
    onClose();
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (busy) return;
      if (e.key === "Escape") {
        if (start) setStart(null);
        else close();
      } else if (e.key === "[") changeThick(thick - 0.5);
      else if (e.key === "]") changeThick(thick + 0.5);
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        undo();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  function undo() {
    if (start) setStart(null);
    else setLines((l) => l.slice(0, -1));
  }

  // Points are in the photo's own pixels; the SVG scales them to the screen.
  const at = (e: React.MouseEvent<SVGSVGElement>): Pt => {
    const r = e.currentTarget.getBoundingClientRect();
    const u = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    const v = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
    return { x: u * size!.w, y: v * size!.h };
  };
  /** Shift keeps the line level or upright. */
  const straight = (a: Pt, b: Pt, shift: boolean): Pt => (!shift ? b : Math.abs(b.x - a.x) >= Math.abs(b.y - a.y) ? { x: b.x, y: a.y } : { x: a.x, y: b.y });
  const px = size ? (thick / 100) * Math.max(size.w, size.h) : 0;
  const add = (a: Pt, b: Pt) => {
    setLines((l) => [...l, { x1: a.x, y1: a.y, x2: b.x, y2: b.y, t: px }]);
    setStart(null);
  };

  function click(e: React.MouseEvent<SVGSVGElement>) {
    if (busy) return;
    setMsg(null);
    const p = at(e);
    const d = down.current;
    down.current = null;
    if (start) return add(start, straight(start, p, e.shiftKey));
    // Press, drag and let go works too, for anyone who expects it.
    if (d && Math.hypot(e.clientX - d.cx, e.clientY - d.cy) > 8) return add(d.p, straight(d.p, p, e.shiftKey));
    setStart(p);
    setHover(p);
  }

  async function run(job: () => Promise<string | null>) {
    setBusy(true);
    setMsg(null);
    const error = await job();
    if (error) {
      setMsg(error);
      setBusy(false);
    }
    // On success the parent closes this editor.
  }
  const save = () =>
    run(() => {
      const { w, h } = size!;
      return onSave(lines.map((l) => ({ x1: l.x1 / w, y1: l.y1 / h, x2: l.x2 / w, y2: l.y2 / h, t: l.t / Math.max(w, h) })));
    });

  const fit = size && room ? Math.min(room.w / size.w, room.h / size.h) : 0;
  const btn = "text-sm px-3 py-2 rounded border border-brand-ink/20 hover:border-brand-ink/50 disabled:opacity-40";
  const from = start ?? null;
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={`Black out ${label}`} className="fixed inset-0 z-[1100] bg-black/70 flex items-center justify-center p-2 sm:p-4">
      <div className="bg-white rounded-lg shadow-2xl w-full max-w-6xl h-full flex flex-col p-3 sm:p-4 gap-3">
        <div className="flex items-center gap-3">
          <h2 className="font-medium flex-1 truncate">Black out: {label}</h2>
          <a href={src} target="_blank" rel="noreferrer" className="text-sm underline text-brand-ink/70">
            Open full size
          </a>
          <button type="button" onClick={close} disabled={busy} aria-label="Close" className={btn}>
            ✕
          </button>
        </div>
        {isCollage && (
          <p className="text-sm rounded border border-orange-600 bg-orange-50 text-orange-900 p-2">
            This is a collage FIA made from other photos. Lines drawn here are lost if it&apos;s ever made again, so black out the single photos first.
          </p>
        )}
        <div ref={view} className="flex-1 min-h-0 overflow-auto bg-neutral-800 rounded">
          <div className="relative mx-auto" style={size && fit ? { width: Math.floor(size.w * fit * zoom), height: Math.floor(size.h * fit * zoom) } : undefined}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={src}
              alt=""
              draggable={false}
              onLoad={(e) => setSize({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
              onError={() => setMsg("This photo couldn't be loaded.")}
              className="block w-full h-full max-w-none select-none"
            />
            {size && (
              <svg
                viewBox={`0 0 ${size.w} ${size.h}`}
                preserveAspectRatio="none"
                className="absolute inset-0 w-full h-full cursor-crosshair"
                onPointerDown={(e) => {
                  down.current = e.pointerType === "mouse" && e.button === 0 ? { p: at(e), cx: e.clientX, cy: e.clientY } : null;
                }}
                onPointerMove={(e) => {
                  const p = at(e);
                  const a = start ?? (down.current && e.buttons === 1 ? down.current.p : null);
                  setHover(a ? straight(a, p, e.shiftKey) : p);
                }}
                onPointerLeave={() => !start && setHover(null)}
                onClick={click}
              >
                {lines.map((l, i) => (
                  <path key={i} d={`M${l.x1} ${l.y1}L${l.x2 + 0.01} ${l.y2}`} stroke="#000" strokeWidth={l.t} strokeLinecap="round" />
                ))}
                {from && hover && <path d={`M${from.x} ${from.y}L${hover.x + 0.01} ${hover.y}`} stroke="#000" strokeOpacity={0.7} strokeWidth={px} strokeLinecap="round" />}
                {!from && hover && <circle cx={hover.x} cy={hover.y} r={px / 2} fill="#000" fillOpacity={0.35} />}
                {from && <circle cx={from.x} cy={from.y} r={Math.max(px / 8, 3)} fill="#facc15" />}
              </svg>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
          <label className="flex items-center gap-2">
            Thickness
            <input type="range" min={THICK_MIN} max={THICK_MAX} step={0.5} value={thick} onChange={(e) => changeThick(Number(e.target.value))} className="w-32 sm:w-48" />
            <svg width="36" height="24" aria-hidden>
              <line x1="12" x2="24" y1="12" y2="12" stroke="#000" strokeWidth={Math.max(1, Math.min(22, size ? px * fit * zoom : 6))} strokeLinecap="round" />
            </svg>
          </label>
          <span className="flex items-center gap-1">
            Zoom
            <button type="button" aria-label="Zoom out" onClick={() => setZoom(ZOOMS[Math.max(0, ZOOMS.indexOf(zoom) - 1)])} disabled={zoom === ZOOMS[0]} className={btn}>
              −
            </button>
            <button type="button" aria-label="Zoom in" onClick={() => setZoom(ZOOMS[Math.min(ZOOMS.length - 1, ZOOMS.indexOf(zoom) + 1)])} disabled={zoom === ZOOMS[ZOOMS.length - 1]} className={btn}>
              +
            </button>
          </span>
          <button type="button" onClick={undo} disabled={busy || (!lines.length && !start)} className={btn}>
            Undo line
          </button>
          {hasBlackouts && (
            <button
              type="button"
              disabled={busy}
              onClick={() => window.confirm("Put the photo back as first uploaded, with no blackouts?") && run(onRemoveAll)}
              className={btn}
            >
              Remove saved blackouts
            </button>
          )}
          <span className="order-first sm:order-none basis-full sm:basis-0 flex-1 sm:min-w-[12rem] text-brand-ink/60">{start ? "Now click where the line ends." : "Click where the line starts, then where it ends."}</span>
          <button type="button" onClick={close} disabled={busy} className={btn}>
            Cancel
          </button>
          <button type="button" onClick={save} disabled={busy || !lines.length || !size} className="text-sm px-4 py-2 rounded font-medium bg-brand-ink text-white disabled:opacity-40">
            {busy ? "Saving…" : "Save"}
          </button>
        </div>
        {msg && <p role="alert" className="text-sm text-red-800">{msg}</p>}
      </div>
    </div>,
    document.body
  );
}
