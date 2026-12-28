"use client";

// Client controls for /admin/ship: start date, sync, the package table with
// selection and pick / invoice / combine / packed / shipped actions.

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import type { ShipOrder, ShipTab } from "@/lib/fulfillment/queue";
import type { WebOrderExtra } from "@/lib/fulfillment/web-orders";
import { ShelfPick, type Searches, type Shelves } from "./ShelfPick";

const VENUE: Record<string, string> = {
  ebay: "eBay",
  mercari: "Mercari",
  poshmark: "Poshmark",
  depop: "Depop",
  whatnot: "Whatnot",
  hip: "Hip",
  tes: "TES",
  fia: "FIA",
};

// eBay photo URLs carry a size (s-l64, s-l500…); ask for the big one.
function bigSrc(url: string) {
  return /ebayimg\.com/i.test(url) ? url.replace(/s-l\d+\./i, "s-l1600.") : url;
}

type ZoomPhoto = { src: string; title: string | null; bin: string | null };

// Thumbnail that pops a large preview beside it on hover, for checking the
// item in hand against the photo while pulling packages.
function HoverZoom({ thumb, photos }: { thumb: string; photos: ZoomPhoto[] }) {
  const [pos, setPos] = useState<{ left: number; top: number; maxW: number; maxH: number } | null>(null);
  const multi = photos.length > 1;

  function show(e: React.MouseEvent<HTMLImageElement>) {
    const r = e.currentTarget.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const gap = 12;
    const maxW = Math.min(multi ? 760 : 560, vw - r.right - gap * 2);
    const maxH = vh - gap * 2;
    setPos({ left: r.right + gap, top: gap, maxW: Math.max(maxW, 240), maxH });
  }

  return (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={thumb}
        alt=""
        className="w-12 h-12 object-cover rounded cursor-zoom-in"
        loading="lazy"
        onMouseEnter={show}
        onMouseLeave={() => setPos(null)}
      />
      {pos && (
        <div
          className="fixed z-50 pointer-events-none flex items-center"
          style={{ left: pos.left, top: pos.top, height: pos.maxH, maxWidth: pos.maxW }}
        >
          <div
            className={`bg-white rounded-lg shadow-2xl ring-1 ring-black/10 p-2 ${multi ? "grid grid-cols-2 gap-2 overflow-hidden" : ""}`}
            style={{ maxHeight: pos.maxH }}
          >
            {photos.map((p, i) => (
              <figure key={i} className="min-w-0">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={bigSrc(p.src)}
                  alt=""
                  className="block object-contain rounded"
                  style={{
                    maxWidth: multi ? (pos.maxW - 24) / 2 : pos.maxW - 16,
                    maxHeight: multi ? (pos.maxH - 40) / Math.ceil(photos.length / 2) - 24 : pos.maxH - 40,
                  }}
                />
                <figcaption className="mt-1 text-xs text-brand-ink/70 truncate">
                  {p.bin && <span className="font-semibold mr-1">{p.bin}</span>}
                  {p.title ?? ""}
                </figcaption>
              </figure>
            ))}
          </div>
        </div>
      )}
    </>
  );
}

async function post(body: Record<string, unknown>) {
  const res = await fetch("/api/admin/ship", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const out = (await res.json().catch(() => ({}))) as { error?: string; updated?: number };
  if (!res.ok) throw new Error(out.error ?? `HTTP ${res.status}`);
  return out;
}

/** Venues that don't print their own packing slip get an FIA/TES invoice. */
export const INVOICE_VENUES = new Set(["mercari", "poshmark", "depop", "tes", "fia", "rnr"]);

const chicagoToday = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Chicago" });

export function StartForm() {
  const router = useRouter();
  const [date, setDate] = useState(chicagoToday());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <form
      className="flex flex-wrap items-center gap-3"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setErr(null);
        try {
          await post({ action: "settings", startDate: date });
          router.refresh();
        } catch (x) {
          setErr((x as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="border rounded px-3 py-2" />
      <button disabled={busy} className="px-4 py-2 rounded bg-brand-ink text-white disabled:opacity-50">
        {busy ? "Starting…" : "Start the queue"}
      </button>
      {err && <span className="text-sm text-red-700">{err}</span>}
    </form>
  );
}

export function SyncButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          await fetch("/api/cron/sales-sync", { cache: "no-store" });
          await post({ action: "sync" });
        } finally {
          setBusy(false);
          router.refresh();
        }
      }}
      className="text-sm px-4 py-2 rounded border border-brand-ink/20 hover:border-brand-ink/50 disabled:opacity-50"
    >
      {busy ? "Checking…" : "Check for new sales"}
    </button>
  );
}

const when = (s: string | null) =>
  s ? new Date(s.endsWith("Z") || s.includes("+") ? s : `${s}Z`).toLocaleString("en-US", { dateStyle: "short", timeStyle: "short" }) : "";
const money = (n: number) => `$${n.toFixed(2)}`;

/** Website / Hip orders: the same delist flag as /admin/tes-orders, plus the
 *  Pirate Ship single-label handoff. The link carries the address and package
 *  in data-lc-pirateship; the Label Combiner extension picks it up and fills
 *  Pirate Ship's form. Without the extension it just copies the address and
 *  opens Pirate Ship. */
function WebOrderActions({ w, many }: { w: WebOrderExtra; many: boolean }) {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function toggleDelist() {
    setSaving(true);
    setErr(null);
    try {
      const res = await fetch(`/api/admin/tes-orders/${w.tesOrderId}/handled`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ handled: !w.delistDone }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      router.refresh();
    } catch (x) {
      setErr(`Failed: ${(x as Error).message}`);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="text-xs mt-1 flex flex-wrap items-center gap-2" onClick={(e) => e.stopPropagation()}>
      {many && <span className="text-brand-ink/50">#{w.tesOrderId.slice(0, 8)}</span>}
      <button
        type="button"
        onClick={toggleDelist}
        disabled={saving}
        title={w.delistDone ? "Marked delisted in Nifty. Click to undo." : "Mark this order's items delisted in Nifty"}
        className={`px-2 py-0.5 rounded font-medium disabled:opacity-50 ${
          w.delistDone ? "bg-green-100 text-green-800 hover:bg-green-200" : "bg-red-700 text-white hover:bg-red-800"
        }`}
      >
        {saving ? "Saving…" : w.delistDone ? "✓ Delisted (undo)" : "Mark delisted in Nifty"}
      </button>
      {w.pirate && (
        <>
          <a
            href="https://ship.pirateship.com/ship/single"
            target="_blank"
            rel="noopener noreferrer"
            data-lc-pirateship={JSON.stringify({
              address: w.pirate.address,
              package: w.pirate.package,
              // Lets the extension send the label's tracking back to this order.
              order: { id: w.tesOrderId, source: w.source },
            })}
            title={`Copy the address and open a Pirate Ship single label (${w.pirate.summary})`}
            className="px-2 py-0.5 rounded-full border border-brand-ink/60 text-brand-ink hover:bg-brand-ink/5"
            onClick={() => {
              navigator.clipboard?.writeText(w.pirate!.address).catch(() => {});
            }}
          >
            → Pirate Ship
          </a>
          <span className="text-brand-ink/50">{w.pirate.summary}</span>
        </>
      )}
      {err && <span className="text-red-700">{err}</span>}
    </div>
  );
}

export function ShipTable({
  orders,
  tab,
  startDate,
  shelves = null,
  searches = null,
  alabama = [],
  web = {},
}: {
  orders: ShipOrder[];
  tab: ShipTab;
  startDate: string;
  shelves?: Shelves;
  searches?: Searches;
  /** COUPON-3: packages shipping to an Alabama address. */
  alabama?: string[];
  /** Website / Hip packages: delist state and Pirate Ship handoff, by package id. */
  web?: Record<string, WebOrderExtra[]>;
}) {
  const alSet = useMemo(() => new Set(alabama), [alabama]);
  const router = useRouter();
  const fresh = useMemo(
    () => new Set(orders.filter((o) => tab === "to_pick" && !o.pickPrintedAt).map((o) => o.id)),
    [orders, tab]
  );
  const [sel, setSel] = useState<Set<string>>(fresh);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [before, setBefore] = useState(chicagoToday());
  const [armed, setArmed] = useState(false);

  const ids = Array.from(sel).filter((id) => orders.some((o) => o.id === id));
  const toggle = (id: string) =>
    setSel((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  /** Keep this row as it is and uncheck every row below it (like Nifty's "include up to here"). */
  const deselectBelow = (idx: number) =>
    setSel((s) => {
      const n = new Set(s);
      for (const o of orders.slice(idx + 1)) n.delete(o.id);
      return n;
    });

  async function act(action: string, only?: string[]) {
    const use = only ?? ids;
    if (!use.length) return;
    setBusy(true);
    setMsg(null);
    try {
      const r = await post({ action, ids: use });
      setMsg(`${r.updated ?? 0} updated.`);
      setSel(new Set());
      router.refresh();
    } catch (x) {
      setMsg(`Failed: ${(x as Error).message}`);
    } finally {
      setBusy(false);
    }
  }

  function openPickList() {
    if (!ids.length) return;
    window.open(`/admin/ship/pick?ids=${ids.join(",")}`, "_blank");
  }

  function openInvoices() {
    if (!ids.length) return;
    window.open(`/admin/ship/invoices?ids=${ids.join(",")}`, "_blank");
  }

  // COUPON-4: the same invoice codes on DYMO labels (57 × 32 mm).
  function openCouponLabels() {
    if (!ids.length) return;
    window.open(`/admin/labels/coupon?ship=${ids.join(",")}`, "_blank");
  }

  const needInvoice = orders.filter((o) => INVOICE_VENUES.has(o.venue) && !o.invoicePrintedAt).map((o) => o.id);

  const btn = "text-sm px-3 py-1.5 rounded border border-brand-ink/20 hover:border-brand-ink/50 disabled:opacity-40";
  const primary = "text-sm px-3 py-1.5 rounded bg-brand-ink text-white hover:bg-brand-ink/80 disabled:opacity-40";

  if (!orders.length) {
    return <p className="text-brand-ink/60">Nothing here.</p>;
  }

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 mb-3 sticky top-0 bg-white/95 py-2 z-10">
        <span className="text-sm text-brand-ink/70 mr-2">{ids.length} selected</span>
        <button type="button" className={btn} onClick={() => setSel(new Set(orders.map((o) => o.id)))}>
          All
        </button>
        <button type="button" className={btn} onClick={() => setSel(new Set())}>
          None
        </button>
        {tab === "to_pick" && (
          <>
            <button type="button" className={btn} onClick={() => setSel(new Set(fresh))}>
              Not yet on a pick list
            </button>
            <button type="button" className={primary} disabled={!ids.length} onClick={openPickList}>
              Print pick list
            </button>
            <button type="button" className={btn} onClick={() => setSel(new Set(needInvoice))}>
              Need an invoice ({needInvoice.length})
            </button>
            <button type="button" className={primary} disabled={!ids.length} onClick={openInvoices}>
              Print invoices
            </button>
            <button type="button" className={btn} disabled={busy || ids.length < 2} onClick={() => act("combine")}>
              Combine selected
            </button>
            <button type="button" className={btn} disabled={busy || !ids.length} onClick={() => act("packed")}>
              Mark packed
            </button>
          </>
        )}
        {(tab === "to_pick" || tab === "packed") && (
          <>
            <button
              type="button"
              className={btn}
              disabled={!ids.length}
              onClick={openCouponLabels}
              title="Print the selected packages' invoice coupon codes on DYMO labels (57 × 32 mm) — same codes as the invoices"
            >
              Coupon labels (DYMO)
            </button>
            <button type="button" className={btn} disabled={busy || !ids.length} onClick={() => act("shipped")}>
              Mark shipped
            </button>
            <button type="button" className={btn} disabled={busy || !ids.length} onClick={() => act("cancel")}>
              Cancel
            </button>
          </>
        )}
        {tab !== "to_pick" && (
          <button type="button" className={btn} disabled={busy || !ids.length} onClick={() => act("reopen")}>
            Back to “to pick”
          </button>
        )}
        {msg && <span className="text-sm text-brand-ink/70">{msg}</span>}
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-brand-ink/60 border-b">
              <th className="py-2 w-14"></th>
              <th className="py-2 w-16"></th>
              <th className="py-2">Item</th>
              <th className="py-2">Bin</th>
              <th className="py-2">Venue</th>
              <th className="py-2">Sold</th>
              <th className="py-2 text-right">Price</th>
              {shelves && (
                <th className="py-2 pl-4" title="Which shelf the invoice's stock line counts (“theephemeralstate.com has over 4,300 postcards…”). Automatic unless you pick one.">
                  Invoice shelf
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {orders.map((o, idx) => {
              const total = o.orderTotal ?? o.lines.reduce((a, l) => a + (l.price ?? 0) * l.quantity, 0);
              const img = o.lines.find((l) => l.imageUrl)?.imageUrl;
              return (
                <tr key={o.id} className="border-b align-top hover:bg-brand-ink/5 cursor-pointer" onClick={() => toggle(o.id)}>
                  <td className="py-2">
                    <input type="checkbox" checked={sel.has(o.id)} onChange={() => toggle(o.id)} onClick={(e) => e.stopPropagation()} />
                    {idx < orders.length - 1 && (
                      <button
                        type="button"
                        title="Uncheck every package below this one"
                        className="block mt-1 text-[10px] leading-tight text-brand-ink/50 hover:text-brand-ink underline whitespace-nowrap"
                        onClick={(e) => {
                          e.stopPropagation();
                          deselectBelow(idx);
                        }}
                      >
                        none below
                      </button>
                    )}
                  </td>
                  <td className="py-2">
                    {img ? (
                      <HoverZoom
                        thumb={img}
                        photos={o.lines
                          .filter((l) => l.imageUrl)
                          .map((l) => ({ src: l.imageUrl as string, title: l.title, bin: l.binSku }))}
                      />
                    ) : (
                      <div className="w-12 h-12 rounded bg-brand-ink/10" />
                    )}
                  </td>
                  <td className="py-2 pr-4">
                    {o.lines.map((l) => (
                      <div key={l.id}>
                        {l.quantity > 1 && <span className="font-semibold">{l.quantity}× </span>}
                        {l.title ?? "(no title)"}
                        {!l.registryItemId && (
                          <a href="/admin/sales" className="ml-2 text-xs text-amber-700 underline" onClick={(e) => e.stopPropagation()}>
                            not matched
                          </a>
                        )}
                      </div>
                    ))}
                    {(o.buyerUsername || o.buyerName) && (
                      <div className="text-xs text-brand-ink/50">
                        {o.buyerUsername && o.venue !== "tes" && o.venue !== "fia" && o.venue !== "rnr" ? `@${o.buyerUsername}` : ""}
                        {o.buyerUsername && o.buyerName ? " · " : ""}
                        {o.buyerName ?? ""}
                        {o.lines.length > 1 && <span className="ml-2">{o.lines.length} items, one package</span>}
                        <a
                          href={`/admin/labels/address?ship=${o.id}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="ml-2 underline text-brand-ink/70"
                          title="Print the buyer's address on the DYMO (57 × 32 mm)"
                          onClick={(e) => e.stopPropagation()}
                        >
                          🏷️ label
                        </a>
                        <a
                          href={`/admin/labels/coupon?ship=${o.id}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="ml-2 underline text-brand-ink/70"
                          title="Print this package's invoice coupon code on the DYMO (57 × 32 mm)"
                          onClick={(e) => e.stopPropagation()}
                        >
                          🎟️ code
                        </a>
                      </div>
                    )}
                    {(web[o.id] ?? []).map((w) => (
                      <WebOrderActions key={w.tesOrderId} w={w} many={(web[o.id] ?? []).length > 1} />
                    ))}
                    {alSet.has(o.id) && (
                      <div className="text-xs mt-1">
                        <span
                          className="px-1.5 py-0.5 rounded bg-brand-ink text-white font-semibold"
                          title="Ships to Alabama: put a Found in Alabama sticker in the package. Its invoice code defaults to FIA."
                        >
                          ★ AL · add sticker
                        </span>
                      </div>
                    )}
                    {o.sameBuyer.length > 0 && (
                      <div className="text-xs mt-1">
                        <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
                          Same buyer as {o.sameBuyer.length} other package{o.sameBuyer.length === 1 ? "" : "s"}
                        </span>
                        <button
                          type="button"
                          className="ml-2 underline text-amber-800 disabled:opacity-40"
                          disabled={busy}
                          onClick={(e) => {
                            e.stopPropagation();
                            act("combine", [o.id, ...o.sameBuyer]);
                          }}
                        >
                          Combine
                        </button>
                      </div>
                    )}
                    {o.invoicePrintedAt && tab === "to_pick" && (
                      <div className="text-xs text-brand-ink/50">invoice printed {when(o.invoicePrintedAt)}</div>
                    )}
                    {o.pickPrintedAt && tab === "to_pick" && (
                      <div className="text-xs text-brand-ink/50">on a pick list {when(o.pickPrintedAt)}</div>
                    )}
                  </td>
                  <td className="py-2 font-mono whitespace-nowrap">
                    {o.lines.map((l) => (
                      <div key={l.id}>{l.binSku ?? <span className="text-amber-700 font-sans text-xs">no bin</span>}</div>
                    ))}
                  </td>
                  <td className="py-2 whitespace-nowrap">{VENUE[o.venue] ?? o.venue}</td>
                  <td className="py-2 whitespace-nowrap">{when(o.soldAt)}</td>
                  <td className="py-2 text-right whitespace-nowrap">{total > 0 ? money(total) : ""}</td>
                  {shelves && (
                    <td className="py-2 pl-4" onClick={(e) => e.stopPropagation()}>
                      <ShelfPick
                        key={`${o.id}:${o.pitchCategoryId ?? ""}:${JSON.stringify(o.pitchSearch ?? null)}`}
                        id={o.id}
                        value={o.pitchCategoryId}
                        auto={shelves.perOrder[o.id]?.auto ?? "automatic"}
                        site={shelves.perOrder[o.id]?.site === "tes" ? "tes" : "fia"}
                        options={shelves.perOrder[o.id]?.options ?? []}
                        all={shelves.all}
                        printed={!!o.invoicePrintedAt}
                        current={searches?.current[o.id] ?? null}
                        suggested={searches?.suggested[o.id] ?? []}
                        recent={searches?.recent ?? []}
                      />
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {tab === "to_pick" && (
        <form
          className="mt-8 flex flex-wrap items-center gap-2 text-sm text-brand-ink/70"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!armed) {
              setArmed(true);
              setMsg(`Click “as shipped” again to mark every package sold before ${before} shipped.`);
              return;
            }
            setArmed(false);
            setBusy(true);
            try {
              const r = await post({ action: "shipped_before", date: before });
              setMsg(`${r.updated ?? 0} marked shipped.`);
              router.refresh();
            } catch (x) {
              setMsg(`Failed: ${(x as Error).message}`);
            } finally {
              setBusy(false);
            }
          }}
        >
          <span>Already packed these through Nifty? Mark everything sold before</span>
          <input type="date" min={startDate} value={before} onChange={(e) => {
              setBefore(e.target.value);
              setArmed(false);
            }} className="border rounded px-2 py-1" />
          <button className={armed ? primary : btn} disabled={busy}>
            as shipped
          </button>
        </form>
      )}
    </div>
  );
}
