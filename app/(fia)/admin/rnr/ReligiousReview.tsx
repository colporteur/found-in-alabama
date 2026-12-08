"use client";

// Religious-flag review for the Revelry & Reverence preview: approve or
// decline title-based suggestions, remove a flag, or flag any listing by
// its eBay item number.

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { PreviewItem } from "@/lib/rnr/preview";

export default function ReligiousReview({
  flagged,
  candidates,
  candidatesTotal,
}: {
  flagged: PreviewItem[];
  candidates: PreviewItem[];
  candidatesTotal: number;
}) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [gone, setGone] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [manualId, setManualId] = useState("");
  const [manualMsg, setManualMsg] = useState<string | null>(null);

  async function save(itemId: string, value: boolean | null, source: "manual" | "backfill") {
    setError(null);
    setBusy((s) => new Set(s).add(itemId));
    try {
      const res = await fetch("/api/admin/rnr/religious", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ itemId, value, source }),
      });
      const json = (await res.json()) as { ok: boolean; error?: string; title?: string };
      if (!res.ok || !json.ok) throw new Error(json.error || `HTTP ${res.status}`);
      setGone((s) => new Set(s).add(itemId));
      return json.title ?? null;
    } catch (err) {
      setError((err as Error).message);
      return null;
    } finally {
      setBusy((s) => {
        const next = new Set(s);
        next.delete(itemId);
        return next;
      });
    }
  }

  async function addManual() {
    setManualMsg(null);
    const id = manualId.trim().match(/\d{9,15}/)?.[0];
    if (!id) {
      setManualMsg("Paste an eBay item number or listing link.");
      return;
    }
    const title = await save(id, true, "manual");
    if (title !== null) {
      setManualMsg(`Flagged: ${title}`);
      setManualId("");
      startTransition(() => router.refresh());
    }
  }

  const shownCandidates = candidates.filter((c) => !gone.has(c.itemId));
  const shownFlagged = flagged.filter((c) => !gone.has(c.itemId));

  return (
    <div className="space-y-6">
      {error && (
        <div className="border-l-4 border-red-500 bg-red-50 p-3 text-sm">{error}</div>
      )}

      <div className="bg-white border border-brand-ink/15 rounded-lg p-5">
        <h3 className="font-medium mb-1">Flag a listing</h3>
        <p className="text-sm text-brand-ink/70 mb-3">
          For anything the suggestions miss. Paste the eBay item number or the listing link.
        </p>
        <div className="flex flex-wrap gap-2">
          <input
            value={manualId}
            onChange={(e) => setManualId(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") addManual();
            }}
            placeholder="eBay item number or link"
            aria-label="eBay item number or link"
            className="flex-1 min-w-[220px] text-sm border border-brand-ink/15 rounded px-3 py-1.5 bg-brand-paper focus:outline-none focus:border-brand-yellow"
          />
          <button
            type="button"
            onClick={addManual}
            className="text-sm px-4 py-1.5 rounded bg-brand-ink text-brand-paper hover:opacity-90"
          >
            Flag as religious
          </button>
        </div>
        {manualMsg && <p className="text-sm text-brand-ink/70 mt-2">{manualMsg}</p>}
      </div>

      <div className="bg-white border border-brand-ink/15 rounded-lg overflow-hidden">
        <div className="px-4 py-2 bg-brand-paper text-xs uppercase tracking-wider text-brand-ink/50">
          Flagged ({shownFlagged.length.toLocaleString()})
        </div>
        {shownFlagged.length === 0 ? (
          <p className="px-4 py-6 text-sm text-brand-ink/50 text-center">Nothing flagged yet.</p>
        ) : (
          <ul className="divide-y divide-brand-ink/5">
            {shownFlagged.map((it) => (
              <Row key={it.itemId} item={it}>
                <button
                  type="button"
                  disabled={busy.has(it.itemId)}
                  onClick={() => save(it.itemId, null, "manual")}
                  className="text-xs px-3 py-1 rounded border border-brand-ink/20 hover:bg-brand-ink/5 disabled:opacity-50"
                >
                  Remove flag
                </button>
              </Row>
            ))}
          </ul>
        )}
      </div>

      <div className="bg-white border border-brand-ink/15 rounded-lg overflow-hidden">
        <div className="px-4 py-2 bg-brand-paper text-xs uppercase tracking-wider text-brand-ink/50">
          Suggestions ({shownCandidates.length.toLocaleString()}
          {candidatesTotal > candidates.length ? ` shown of ${candidatesTotal.toLocaleString()}` : ""})
        </div>
        {shownCandidates.length === 0 ? (
          <p className="px-4 py-6 text-sm text-brand-ink/50 text-center">
            {candidatesTotal > candidates.length ? "This batch is done. Reload for the next." : "No suggestions."}
          </p>
        ) : (
          <ul className="divide-y divide-brand-ink/5">
            {shownCandidates.map((it) => (
              <Row key={it.itemId} item={it}>
                <button
                  type="button"
                  disabled={busy.has(it.itemId)}
                  onClick={() => save(it.itemId, true, "backfill")}
                  className="text-xs px-3 py-1 rounded bg-brand-yellow text-brand-ink hover:opacity-90 disabled:opacity-50"
                >
                  Yes
                </button>
                <button
                  type="button"
                  disabled={busy.has(it.itemId)}
                  onClick={() => save(it.itemId, false, "backfill")}
                  className="text-xs px-3 py-1 rounded border border-brand-ink/20 hover:bg-brand-ink/5 disabled:opacity-50"
                >
                  No
                </button>
              </Row>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function Row({ item, children }: { item: PreviewItem; children: React.ReactNode }) {
  return (
    <li className="flex items-center gap-3 px-4 py-2 text-sm">
      {item.imageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={item.imageUrl} alt="" loading="lazy" className="w-10 h-10 object-cover rounded border border-brand-ink/10 shrink-0" />
      ) : (
        <span className="w-10 h-10 rounded bg-brand-paper shrink-0" />
      )}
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
          {item.cue ? ` · cue: ${item.cue}` : ""}
          {item.price ? ` · $${item.price}` : ""}
        </p>
      </div>
      <div className="flex items-center gap-2 shrink-0">{children}</div>
    </li>
  );
}
