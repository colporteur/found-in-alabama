"use client";

// Options for ONE invoice, above it on the print screen (never printed):
// second label on or off, which items it lists, a note to the buyer, and
// where the haul story line and the We buy line point. Saved in this browser by InvoiceSheets.

import { useState } from "react";
import { NOTE_MAX, PICK_LIMIT, type InvoiceOptions, type StoryMode, type WeBuyChoice } from "@/lib/shop/invoice-options";
import type { Page2Item } from "@/lib/shop/invoice-page2-core";
import type { InvoiceData, WeBuyLine } from "./InvoiceSheets";

const STORE = { fia: "Found in Alabama", tes: "Ephemeral State", rnr: "Revelry & Reverence" } as const;

export function OptionsBar({
  inv,
  weBuyLines,
  options,
  second,
  storyMode,
  sold,
  matching = false,
  onChange,
}: {
  /** As it came, before this invoice's choices. */
  inv: InvoiceData;
  weBuyLines: WeBuyLine[];
  options: InvoiceOptions;
  /** The second label prints for this package (after the toolbar and its own box). */
  second: boolean;
  /** The toolbar's choice, used until this invoice has its own. */
  storyMode: StoryMode;
  sold: ReadonlySet<string>;
  /** The AI is still choosing this package's items. */
  matching?: boolean;
  onChange: (patch: Partial<InvoiceOptions>) => void;
}) {
  const [noteOpen, setNoteOpen] = useState(false);
  const [picking, setPicking] = useState(false);
  const mode = options.story ?? storyMode;
  const lost = (options.picks ?? []).filter((p) => p.id && sold.has(p.id));
  const showNote = noteOpen || !!options.note;
  return (
    <div className="no-print inv-opts">
      <div className="inv-opts-row">
        <b>{inv.buyer ?? "This invoice"}</b>
        {inv.page2 && (
          <label>
            <input type="checkbox" checked={second} onChange={(e) => onChange({ page2: e.target.checked })} /> 2nd page
          </label>
        )}
        {inv.page2 && second && (
          <button type="button" onClick={() => setPicking((v) => !v)}>
            {picking ? "Done choosing" : options.picks?.length ? `Items: ${options.picks.length} chosen` : "Choose items"}
          </button>
        )}
        <label>
          Haul story{" "}
          <select value={mode} onChange={(e) => onChange({ story: e.target.value as StoryMode })}>
            <option value="haul">{inv.haul ? "Its own haul" : "Its own haul (not known)"}</option>
            <option value="general">General page</option>
            <option value="off">Off</option>
          </select>
        </label>
        {weBuyLines.length > 0 && (
          <label>
            We buy{" "}
            <select value={options.weBuy ?? ""} onChange={(e) => onChange({ weBuy: (e.target.value || undefined) as WeBuyChoice | undefined })}>
              <option value="">Automatic ({inv.weBuy ? STORE[inv.weBuy.site] : "none"})</option>
              {weBuyLines.map((l) => (
                <option key={l.site} value={l.site} title={l.text}>
                  {STORE[l.site]}
                </option>
              ))}
              <option value="off">Off</option>
            </select>
          </label>
        )}
        {!showNote && (
          <button type="button" onClick={() => setNoteOpen(true)}>
            Add a note
          </button>
        )}
      </div>
      {inv.page2?.match && second && (options.picks?.length ?? 0) < PICK_LIMIT && (
        <p className="inv-opts-where">
          {matching ? (
            "Choosing items…"
          ) : (
            <>
              {!inv.page2.match.sure && <b className="inv-opts-look">Worth a look: </b>}
              {inv.page2.match.about ? `items matched for ${inv.page2.match.about}` : inv.page2.match.sure ? "items matched by place, words and kind" : "no strong match in stock, or not sure what they collect"}
            </>
          )}
        </p>
      )}
      {mode === "haul" && (
        <p className="inv-opts-where">{inv.haul ? `Links to: ${inv.haul.title}` : "No single published haul on record, so it links to the general page."}</p>
      )}
      {options.weBuy === "rnr" && !inv.near && (
        <p className="inv-opts-where inv-opts-warn">This buyer isn&apos;t known to be in Alabama or Georgia, where you buy records and libraries.</p>
      )}
      {lost.length > 0 && (
        <p className="inv-opts-where inv-opts-warn">
          No longer for sale, so an automatic pick took its place: {lost.map((p) => p.title).join("; ")}
        </p>
      )}
      {showNote && (
        <textarea
          rows={2}
          maxLength={NOTE_MAX}
          value={options.note ?? ""}
          placeholder="A short note to this buyer"
          aria-label="Note to the buyer"
          onChange={(e) => {
            setNoteOpen(true);
            onChange({ note: e.target.value });
          }}
        />
      )}
      {inv.page2 && second && picking && <Picker inv={inv} picks={(options.picks ?? []).filter((p) => !p.id || !sold.has(p.id))} onPicks={(picks) => onChange({ picks })} />}
    </div>
  );
}

function Picker({ inv, picks, onPicks }: { inv: InvoiceData; picks: Page2Item[]; onPicks: (p: Page2Item[]) => void }) {
  const p2 = inv.page2!;
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Page2Item[] | null>(null);
  const [state, setState] = useState<"idle" | "busy" | "failed">("idle");
  const chosen = new Set(picks.map((p) => p.id));
  const list = [...picks, ...(found ?? p2.items).filter((x) => x.id && !chosen.has(x.id))];

  async function search() {
    if (!q.trim()) {
      setFound(null);
      setState("idle");
      return;
    }
    setState("busy");
    try {
      const res = await fetch("/api/admin/ship", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "page2_search", venue: p2.venue, q, target: p2.target }),
      });
      const r = await res.json();
      if (!res.ok || !Array.isArray(r.items)) throw new Error();
      setFound(r.items);
      setState("idle");
    } catch {
      setState("failed");
    }
  }

  return (
    <div className="inv-pick">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void search();
        }}
      >
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search everything on ${p2.pitch.name}`} aria-label="Search your inventory" />
        <button type="submit" disabled={state === "busy"}>
          {state === "busy" ? "Searching…" : "Search"}
        </button>
      </form>
      <p className="inv-opts-where">
        {state === "failed" ? (
          <span className="inv-opts-warn">The search didn&apos;t work. Try again.</span>
        ) : found ? (
          `${found.length === 0 ? "Nothing found" : `${found.length} found`} for that search. Clear it to see the matches again.`
        ) : (
          p2.match ? "Best matches first." : "From the same shelf, closest in price."
        )}{" "}
        {picks.length} of {PICK_LIMIT} chosen; empty places fill automatically.
      </p>
      <div className="inv-pick-list">
        {list.map((it) => {
          const on = chosen.has(it.id);
          return (
            <label key={it.id} className="inv-pick-item">
              <input
                type="checkbox"
                checked={on}
                disabled={!on && picks.length >= PICK_LIMIT}
                onChange={() => onPicks(on ? picks.filter((p) => p.id !== it.id) : [...picks, it])}
              />
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {it.img && <img src={it.img} alt="" loading="lazy" />}
              <span>{it.title}</span>
              {it.price && <b>${it.price}</b>}
            </label>
          );
        })}
      </div>
    </div>
  );
}
