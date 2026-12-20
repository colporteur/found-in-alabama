"use client";

// Small interactive pieces of the storefront kit page: a copy button and a
// "done" tick per step. Ticks are remembered in this browser only.

import { useEffect, useState } from "react";

export function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        } catch {
          /* clipboard blocked: the text is on the page to select by hand */
        }
      }}
      className="text-xs font-medium px-3 py-1.5 rounded border border-brand-ink/25 hover:bg-brand-yellow/30"
    >
      {copied ? "Copied" : label}
    </button>
  );
}

const KEY = "fia-ebay-storefront-kit-done";

export function DoneTick({ id }: { id: string }) {
  const [done, setDone] = useState(false);
  useEffect(() => {
    try {
      const all = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, boolean>;
      setDone(!!all[id]);
    } catch {
      /* no saved ticks */
    }
  }, [id]);
  return (
    <label className="flex items-center gap-2 text-sm cursor-pointer select-none">
      <input
        type="checkbox"
        checked={done}
        onChange={(e) => {
          setDone(e.target.checked);
          try {
            const all = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, boolean>;
            all[id] = e.target.checked;
            localStorage.setItem(KEY, JSON.stringify(all));
          } catch {
            /* ticks just won't be remembered */
          }
        }}
        className="h-4 w-4"
      />
      {done ? "Done on eBay" : "Mark done"}
    </label>
  );
}
