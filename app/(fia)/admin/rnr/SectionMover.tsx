"use client";

// One of the new eBay store categories (Hymnals, Bibles, Church Cookbooks):
// the listings whose titles suggest it, with a tick each, and a button
// that moves the ticked ones on eBay one at a time.

import { useRef, useState } from "react";
import type { PreviewItem, PreviewSection } from "@/lib/rnr/preview";

type RowState = "idle" | "moving" | "moved" | "failed";

export default function SectionMover({ section }: { section: PreviewSection }) {
  const [ticked, setTicked] = useState<Set<string>>(() => new Set(section.items.map((i) => i.itemId)));
  const [state, setState] = useState<Record<string, RowState>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [running, setRunning] = useState(false);
  const [armed, setArmed] = useState(false);
  const stopRef = useRef(false);

  const pending = section.items.filter((i) => ticked.has(i.itemId) && state[i.itemId] !== "moved");
  const movedCount = Object.values(state).filter((s) => s === "moved").length;
  const failedCount = Object.values(state).filter((s) => s === "failed").length;

  function toggle(id: string) {
    setTicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function run() {
    if (running || pending.length === 0) return;
    // Two clicks: the first arms the button, the second moves the listings.
    if (!armed) {
      setArmed(true);
      return;
    }
    setArmed(false);
    setRunning(true);
    stopRef.current = false;
    for (const item of pending) {
      if (stopRef.current) break;
      setState((p) => ({ ...p, [item.itemId]: "moving" }));
      try {
        const res = await fetch("/api/admin/rnr/move-section", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ itemId: item.itemId, section: section.key }),
        });
        const json = (await res.json()) as { ok: boolean; error?: string };
        if (!res.ok || !json.ok) throw new Error(json.error || `HTTP ${res.status}`);
        setState((p) => ({ ...p, [item.itemId]: "moved" }));
      } catch (err) {
        setState((p) => ({ ...p, [item.itemId]: "failed" }));
        setErrors((p) => ({ ...p, [item.itemId]: (err as Error).message }));
      }
    }
    setRunning(false);
  }

  return (
    <div className="bg-white border border-brand-ink/15 rounded-lg p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-3 mb-2">
        <h3 className="font-medium">{section.name}</h3>
        <span className="text-sm text-brand-ink/60">
          {section.toMove.toLocaleString()} to move
          {section.alreadyIn > 0 ? ` · ${section.alreadyIn.toLocaleString()} already in` : ""}
        </span>
      </div>

      {!section.categoryId ? (
        <p className="text-sm text-brand-ink/60">
          This store category does not exist yet. Create it on eBay, then re-sync on Store categories.
        </p>
      ) : section.items.length === 0 ? (
        <p className="text-sm text-brand-ink/50">Nothing left to move.</p>
      ) : (
        <>
          <p className="text-xs uppercase tracking-wider text-brand-ink/50 mb-1">Where they are now</p>
          <ul className="text-sm mb-4">
            {section.from.slice(0, 8).map((f) => (
              <li key={f.name} className="flex justify-between gap-3">
                <span className="truncate">{f.name}</span>
                <span className="tabular-nums text-brand-ink/60">{f.count}</span>
              </li>
            ))}
            {section.from.length > 8 && <li className="text-brand-ink/50">and {section.from.length - 8} more</li>}
          </ul>

          <div className="flex flex-wrap items-center gap-3 mb-3">
            <button
              type="button"
              onClick={run}
              disabled={running || pending.length === 0}
              className={`text-sm px-4 py-1.5 rounded hover:opacity-90 disabled:opacity-40 ${
                armed ? "bg-brand-yellow text-brand-ink" : "bg-brand-ink text-brand-paper"
              }`}
            >
              {running
                ? "Moving…"
                : armed
                ? `Confirm: change ${pending.length} live eBay listing${pending.length === 1 ? "" : "s"}`
                : `Move ${pending.length} ticked to ${section.name}`}
            </button>
            {armed && !running && (
              <button
                type="button"
                onClick={() => setArmed(false)}
                className="text-sm px-3 py-1.5 rounded border border-brand-ink/20 hover:bg-brand-ink/5"
              >
                Cancel
              </button>
            )}
            {running && (
              <button
                type="button"
                onClick={() => {
                  stopRef.current = true;
                }}
                className="text-sm px-3 py-1.5 rounded border border-brand-ink/20 hover:bg-brand-ink/5"
              >
                Stop after this one
              </button>
            )}
            <button
              type="button"
              disabled={running}
              onClick={() => setTicked(new Set(section.items.map((i) => i.itemId)))}
              className="text-xs text-brand-ink/60 hover:text-brand-ink disabled:opacity-40"
            >
              Tick all
            </button>
            <button
              type="button"
              disabled={running}
              onClick={() => setTicked(new Set())}
              className="text-xs text-brand-ink/60 hover:text-brand-ink disabled:opacity-40"
            >
              Untick all
            </button>
            {(movedCount > 0 || failedCount > 0) && (
              <span className="text-sm text-brand-ink/70">
                {movedCount} moved{failedCount > 0 ? `, ${failedCount} failed` : ""}
              </span>
            )}
          </div>

          <ul className="divide-y divide-brand-ink/5 border-t border-brand-ink/5">
            {section.items.map((it) => (
              <Row
                key={it.itemId}
                item={it}
                ticked={ticked.has(it.itemId)}
                state={state[it.itemId] ?? "idle"}
                error={errors[it.itemId]}
                disabled={running}
                onToggle={() => toggle(it.itemId)}
              />
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function Row({
  item,
  ticked,
  state,
  error,
  disabled,
  onToggle,
}: {
  item: PreviewItem;
  ticked: boolean;
  state: RowState;
  error?: string;
  disabled: boolean;
  onToggle: () => void;
}) {
  return (
    <li className="flex items-center gap-3 py-2 text-sm">
      <input
        type="checkbox"
        checked={ticked}
        disabled={disabled || state === "moved"}
        onChange={onToggle}
        aria-label={`Move ${item.title}`}
      />
      <div className="flex-1 min-w-0">
        <a
          href={`https://www.ebay.com/itm/${item.itemId}`}
          target="_blank"
          rel="noreferrer"
          className="block truncate hover:underline"
          title={item.title}
        >
          {item.title}
        </a>
        <p className="text-xs text-brand-ink/50 truncate">
          {item.categories}
          {item.price ? ` · $${item.price}` : ""}
          {error ? ` · ${error}` : ""}
        </p>
      </div>
      <span
        className={`text-xs shrink-0 ${
          state === "moved" ? "text-green-700" : state === "failed" ? "text-red-600" : "text-brand-ink/40"
        }`}
      >
        {state === "moving" ? "moving…" : state === "moved" ? "moved" : state === "failed" ? "failed" : ""}
      </span>
    </li>
  );
}
