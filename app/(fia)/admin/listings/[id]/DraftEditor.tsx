"use client";

// Hand-editing for a listing draft (Phase LIST-1). The AI writer (LIST-2)
// fills the same fields; saving here marks the draft as edited by hand.

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import type { SearchTerms } from "@/lib/listings/search-terms";
import { SearchLinks } from "../SearchLinks";

type Fields = {
  title: string;
  description: string;
  condition: string;
  conditionNote: string;
  ebayCategoryId: string;
  ebayCategoryName: string;
  itemSpecifics: string;
  price: string;
  binSku: string;
  weightOz: string;
  quantity: string;
  notes: string;
  shippingProfile: string;
  poshmarkPrice: string;
  storeCategory1: string;
  storeCategory2: string;
};

const CONDITIONS = ["Used", "Pre-owned - Good", "Pre-owned - Fair", "Like New", "New", "For parts or not working"];
const EDITABLE = new Set(["uploading", "ready", "review", "sent_back"]);

export function DraftEditor({
  id,
  status,
  initial,
  storeOptions,
  assumedWeight = null,
  searchTerms = null,
}: {
  id: string;
  status: string;
  initial: Fields;
  storeOptions: Array<{ id: string; path: string }>;
  /** Words for the WorthPoint / eBay sold links under the title. */
  searchTerms?: SearchTerms | null;
  /** What the writer assumed when no weight was given (sent to Nifty unless you type one). */
  assumedWeight?: { oz: number | null; reason: string } | null;
}) {
  const router = useRouter();
  const [f, setF] = useState<Fields>(initial);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const editable = EDITABLE.has(status);
  // The page has a slot under its heading for a second Save (this form sits at the bottom).
  const [topSlot, setTopSlot] = useState<HTMLElement | null>(null);
  useEffect(() => setTopSlot(document.getElementById("draft-save-top")), []);
  const set = (k: keyof Fields) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  async function save(back = false) {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch(`/api/admin/listings/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...f, storeCategoryIds: [f.storeCategory1, f.storeCategory2].filter(Boolean) }),
      });
      const out = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !out.ok) throw new Error(out.error ?? `HTTP ${res.status}`);
      setMsg("Saved.");
      if (back) router.push("/admin/listings");
      router.refresh();
    } catch (err) {
      setMsg(`Not saved: ${(err as Error).message}`);
    } finally {
      setBusy(false);
    }
  }

  async function act(action: "discard" | "restore") {
    if (
      action === "discard" &&
      !confirm(
        status === "published"
          ? "Remove this card from Listings? The live listing and the sale are not touched; you can restore the card later."
          : "Discard this draft? The photos stay in storage; you can restore it later."
      )
    )
      return;
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/listings/${id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const out = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(out.error ?? `HTTP ${res.status}`);
      router.refresh();
    } catch (err) {
      setMsg(`Failed: ${(err as Error).message}`);
    } finally {
      setBusy(false);
    }
  }

  const input = "w-full border border-brand-ink/20 rounded px-2 py-1 text-sm disabled:bg-brand-ink/5";
  const label = "block text-xs uppercase tracking-wider text-brand-ink/50 mb-1";

  // Shown three times: under the page heading, below the description, and at the end.
  const saveButton = editable && (
    <>
    <button
      type="button"
      onClick={() => save()}
      disabled={busy}
      className="text-sm px-4 py-2 rounded font-medium bg-brand-ink text-white hover:bg-brand-ink/80 disabled:opacity-50"
    >
      {busy ? "Saving…" : "Save"}
    </button>
    <button
      type="button"
      onClick={() => save(true)}
      disabled={busy}
      className="text-sm px-4 py-2 rounded font-medium border border-brand-ink text-brand-ink hover:bg-brand-ink/5 disabled:opacity-50"
    >
      Save and return to Listings
    </button>
    </>
  );
  const saveRow = editable && (
    <div className="flex flex-wrap items-center gap-3">
      {saveButton}
      {msg && <span className="text-sm text-brand-ink/70">{msg}</span>}
    </div>
  );

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      {topSlot && saveRow && createPortal(<div className="mb-6">{saveRow}</div>, topSlot)}
      <div className="lg:col-span-2 space-y-4">
        <div>
          <label className={label}>
            Title <span className="normal-case">({f.title.length}/80)</span>
          </label>
          <input className={input} maxLength={80} value={f.title} onChange={set("title")} disabled={!editable} />
          <SearchLinks key={searchTerms?.at} id={id} initial={searchTerms} title={f.title} />
        </div>
        <div>
          <label className={label}>
            Description{" "}
            <span className="normal-case">
              ({f.description.length} characters — the first ~1,000 must stand alone for Mercari and Depop)
            </span>
          </label>
          <textarea className={`${input} h-64 font-mono`} value={f.description} onChange={set("description")} disabled={!editable} />
        </div>
        {saveRow}
        <div>
          <label className={label}>Item specifics (one per line, “Name: value”; several values with “ | ”)</label>
          <textarea className={`${input} h-40 font-mono`} value={f.itemSpecifics} onChange={set("itemSpecifics")} disabled={!editable} />
        </div>
      </div>
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={label}>Price ($)</label>
            <input className={input} inputMode="decimal" value={f.price} onChange={set("price")} disabled={!editable} />
          </div>
          <div>
            <label className={label}>Poshmark price ($)</label>
            <input className={input} inputMode="decimal" value={f.poshmarkPrice} onChange={set("poshmarkPrice")} disabled={!editable} placeholder="same as eBay" />
          </div>
          <div>
            <label className={label}>Quantity</label>
            <input className={input} inputMode="numeric" value={f.quantity} onChange={set("quantity")} disabled={!editable} />
          </div>
          <div>
            <label className={label}>Bin (SKU)</label>
            <input className={input} value={f.binSku} onChange={set("binSku")} disabled={!editable} />
          </div>
          <div>
            <label className={label}>Weight (oz)</label>
            <input
              className={input}
              inputMode="decimal"
              value={f.weightOz}
              onChange={set("weightOz")}
              disabled={!editable}
              placeholder={assumedWeight?.oz ? `assumed ${assumedWeight.oz}` : "weigh it"}
            />
            {!f.weightOz && assumedWeight && (
              <p className="text-xs text-brand-ink/50 mt-1">
                {assumedWeight.oz ? `Sent to Nifty as ${assumedWeight.oz} oz (${assumedWeight.reason}). Type a weight to override.` : `No weight assumed (${assumedWeight.reason}).`}
              </p>
            )}
          </div>
        </div>
        <div>
          <label className={label}>eBay shipping</label>
          <select className={input} value={f.shippingProfile} onChange={set("shippingProfile")} disabled={!editable}>
            <option value="">—</option>
            <option value="envelope">Standard Envelope (≤ $20, ≤ 3.5 oz, eligible category)</option>
            <option value="calculated">Calculated (GA/Priority USPS + FedEx + UPS)</option>
            <option value="media">Media Mail (books &amp; media)</option>
          </select>
        </div>
        <div>
          <label className={label}>Condition</label>
          <input className={input} list="conditions" value={f.condition} onChange={set("condition")} disabled={!editable} />
          <datalist id="conditions">
            {CONDITIONS.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </div>
        <div>
          <label className={label}>Condition note</label>
          <textarea className={`${input} h-20`} value={f.conditionNote} onChange={set("conditionNote")} disabled={!editable} />
        </div>
        <div>
          <label className={label}>eBay store categories</label>
          {(["storeCategory1", "storeCategory2"] as const).map((k) => (
            <select key={k} className={`${input} mb-2`} value={f[k]} onChange={set(k)} disabled={!editable}>
              <option value="">—</option>
              {storeOptions.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.path}
                </option>
              ))}
            </select>
          ))}
        </div>
        <div className="grid grid-cols-3 gap-3">
          <div>
            <label className={label}>eBay cat. id</label>
            <input className={input} value={f.ebayCategoryId} onChange={set("ebayCategoryId")} disabled={!editable} />
          </div>
          <div className="col-span-2">
            <label className={label}>eBay category</label>
            <input className={input} value={f.ebayCategoryName} onChange={set("ebayCategoryName")} disabled={!editable} />
          </div>
        </div>
        <div>
          <label className={label}>Notes for the writer (private)</label>
          <textarea className={`${input} h-24`} value={f.notes} onChange={set("notes")} disabled={!editable} />
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {saveButton}
          {status === "discarded" ? (
            <button type="button" onClick={() => act("restore")} disabled={busy} className="text-sm px-3 py-2 rounded border border-brand-ink/20">
              Restore
            </button>
          ) : (
            status !== "approved" && (
              <button type="button" onClick={() => act("discard")} disabled={busy} className="text-sm px-3 py-2 rounded border border-brand-ink/20 text-red-800">
                {status === "published" ? "Remove from listings" : "Discard"}
              </button>
            )
          )}
          {msg && <span className="text-sm text-brand-ink/70">{msg}</span>}
        </div>
        <p className="text-xs text-brand-ink/50">Nothing on this page publishes anything.</p>
      </div>
    </div>
  );
}
