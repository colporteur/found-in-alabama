"use client";

// Price-check links for one draft: broad and tight words, each opening
// WorthPoint's search page or eBay's sold listings in a new tab. Plain links
// Todd clicks one at a time: never fetched, prefetched or opened in bulk
// (see lib/listings/search-terms.ts).

import { useState } from "react";
import { ebaySoldUrl, termsOutdated, worthPointUrl, type SearchTerms } from "@/lib/listings/search-terms";

export function SearchLinks({
  id,
  initial,
  title,
  compact = false,
}: {
  id: string;
  initial: SearchTerms | null;
  /** The title on screen, saved or not. */
  title: string;
  compact?: boolean;
}) {
  const [terms, setTerms] = useState<SearchTerms | null>(initial);
  const [edit, setEdit] = useState<{ broad: string; tight: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function call(method: "POST" | "PUT", body: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/listings/${id}/search-terms`, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...body, title }),
      });
      const out = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; terms?: SearchTerms | null };
      if (!res.ok || !out.ok) throw new Error(out.error ?? `HTTP ${res.status}`);
      setTerms(out.terms ?? null);
      setEdit(null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const small = compact ? "text-[11px]" : "text-sm";
  const act = "underline text-brand-ink/60 hover:text-brand-ink disabled:opacity-40";
  const startEdit = () => setEdit({ broad: terms?.broad ?? "", tight: terms?.tight ?? "" });
  const outdated = terms ? termsOutdated(terms, title) : false;

  if (edit) {
    const save = () => call("PUT", edit);
    return (
      <div className={`${small} mt-1 px-1.5 space-y-1`}>
        {(["broad", "tight"] as const).map((k) => (
          <label key={k} className="flex items-center gap-2">
            <span className="w-10 capitalize text-brand-ink/60">{k}</span>
            <input
              value={edit[k]}
              maxLength={100}
              onChange={(e) => setEdit({ ...edit, [k]: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  if (!busy) save();
                }
                if (e.key === "Escape") setEdit(null);
              }}
              className="flex-1 min-w-0 border border-brand-ink/20 rounded px-1.5 py-0.5"
            />
          </label>
        ))}
        <div className="flex gap-3">
          <button type="button" onClick={save} disabled={busy} className={act}>
            {busy ? "Saving…" : "Save words"}
          </button>
          <button type="button" onClick={() => setEdit(null)} disabled={busy} className={act}>
            Cancel
          </button>
        </div>
        {error && <p className="text-red-800">{error}</p>}
      </div>
    );
  }

  return (
    <div className={`${small} mt-1 px-1.5 space-y-0.5`}>
      {terms &&
        (["broad", "tight"] as const).map((k) =>
          terms[k] ? (
            <p key={k} className="leading-snug">
              <span className="capitalize text-brand-ink/50">{k}</span> <span>{terms[k]}</span>{" "}
              <span className="whitespace-nowrap">
                <a href={worthPointUrl(terms[k])} target="_blank" rel="noopener noreferrer" className="underline font-medium">
                  WorthPoint
                </a>
                {" · "}
                <a href={ebaySoldUrl(terms[k])} target="_blank" rel="noopener noreferrer" className="underline font-medium">
                  eBay sold
                </a>
              </span>
            </p>
          ) : null
        )}
      <p className="flex flex-wrap gap-x-3">
        <button type="button" onClick={() => call("POST", {})} disabled={busy} className={act}>
          {busy ? "Finding words…" : terms ? "Redo words" : "Make price-check links"}
        </button>
        <button type="button" onClick={startEdit} disabled={busy} className={act}>
          {terms ? "Edit" : "Type my own"}
        </button>
        {outdated && <span className="text-amber-800">title changed since</span>}
      </p>
      {error && <p className="text-red-800">{error}</p>}
    </div>
  );
}
