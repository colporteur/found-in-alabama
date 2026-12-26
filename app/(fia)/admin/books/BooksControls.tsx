"use client";

// Small client controls for the books pages: postage per package, the haul
// form, fee rates, and the haul/cost panel on a listing draft.

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { FeeRule } from "@/lib/books/fees";

async function post(body: Record<string, unknown>) {
  const res = await fetch("/api/admin/books", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const out = (await res.json().catch(() => ({}))) as { error?: string; id?: string };
  if (!res.ok) throw new Error(out.error ?? `HTTP ${res.status}`);
  return out;
}

export function PostageInput({ orderId, value }: { orderId: string; value: number | null }) {
  const router = useRouter();
  const [v, setV] = useState(value == null ? "" : value.toFixed(2));
  const [state, setState] = useState<"idle" | "saving" | "error">("idle");
  return (
    <input
      value={v}
      inputMode="decimal"
      placeholder="$"
      title="What the label cost you"
      onChange={(e) => setV(e.target.value)}
      onBlur={async () => {
        const next = v.trim() === "" ? null : v.replace(/[^0-9.]/g, "");
        if ((next == null && value == null) || (next != null && value != null && Number(next) === value)) return;
        setState("saving");
        try {
          await post({ action: "postage", orderId, cost: next });
          setState("idle");
          router.refresh();
        } catch {
          setState("error");
        }
      }}
      className={`w-20 border rounded px-2 py-1 text-right ${state === "error" ? "border-red-500" : ""} ${
        value == null ? "bg-amber-50" : ""
      }`}
    />
  );
}

const KIND_LABEL: Record<string, string> = {
  estate_sale: "Estate sale",
  auction: "Auction",
  thrift: "Thrift",
  yard_sale: "Yard sale",
  online: "Online",
  other: "Other",
};

export type HaulFormValue = {
  id?: string;
  name: string;
  acquiredOn: string;
  kind: string;
  totalCost: string;
  notes: string;
  postSlug: string;
  expectedListings: string;
  paidWith: string;
};

/** A published journal post, for the pickers. */
export type PostOption = { slug: string; title: string; date: string };

function JournalSelect({
  posts,
  value,
  onChange,
  className,
  emptyLabel = "— none —",
}: {
  posts: PostOption[];
  value: string;
  onChange: (slug: string) => void;
  className?: string;
  emptyLabel?: string;
}) {
  const known = posts.some((p) => p.slug === value);
  return (
    <select className={className} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{emptyLabel}</option>
      {value && !known && <option value={value}>{value} (not a published post)</option>}
      {posts.map((p) => (
        <option key={p.slug} value={p.slug}>
          {p.title}
          {p.date ? ` (${p.date})` : ""}
        </option>
      ))}
    </select>
  );
}

export function HaulForm({ initial, onDone, posts = [] }: { initial?: HaulFormValue; onDone?: () => void; posts?: PostOption[] }) {
  const router = useRouter();
  const [f, setF] = useState<HaulFormValue>(
    initial ?? {
      name: "",
      acquiredOn: new Date().toLocaleDateString("en-CA", { timeZone: "America/Chicago" }),
      kind: "estate_sale",
      totalCost: "",
      notes: "",
      postSlug: "",
      expectedListings: "",
      paidWith: "",
    }
  );
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const set = (k: keyof HaulFormValue) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const input = "border rounded px-3 py-2 text-sm";
  return (
    <form
      className="flex flex-wrap items-end gap-3"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setErr(null);
        try {
          await post({ action: "haul", ...f, totalCost: f.totalCost.replace(/[^0-9.]/g, "") || null });
          if (!initial) setF({ ...f, name: "", totalCost: "", notes: "", postSlug: "", expectedListings: "", paidWith: "" });
          onDone?.();
          router.refresh();
        } catch (x) {
          setErr((x as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <label className="text-sm">
        <span className="block text-brand-ink/60 mb-1">Journal post</span>
        <JournalSelect
          className={`${input} w-64`}
          posts={posts}
          value={f.postSlug}
          onChange={(slug) => {
            const p = posts.find((x) => x.slug === slug);
            setF({
              ...f,
              postSlug: slug,
              // Fill in a blank name/date from the post.
              name: p && !f.name.trim() ? p.title : f.name,
              acquiredOn: !initial && p?.date ? p.date : f.acquiredOn,
            });
          }}
        />
      </label>
      <label className="text-sm">
        <span className="block text-brand-ink/60 mb-1">Name</span>
        <input className={`${input} w-64`} value={f.name} onChange={set("name")} placeholder="Smith estate sale, Anniston" />
      </label>
      <label className="text-sm">
        <span className="block text-brand-ink/60 mb-1">Date</span>
        <input type="date" className={input} value={f.acquiredOn} onChange={set("acquiredOn")} />
      </label>
      <label className="text-sm">
        <span className="block text-brand-ink/60 mb-1">Kind</span>
        <select className={input} value={f.kind} onChange={set("kind")}>
          {Object.entries(KIND_LABEL).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </label>
      <label className="text-sm">
        <span className="block text-brand-ink/60 mb-1">Total paid</span>
        <input className={`${input} w-28`} inputMode="decimal" value={f.totalCost} onChange={set("totalCost")} placeholder="$" title="Everything you paid, including buyer's premium and tax. Leave out gas; that goes in mileage." />
      </label>
      <label className="text-sm">
        <span className="block text-brand-ink/60 mb-1">Paid with (optional)</span>
        <select className={input} value={f.paidWith} onChange={set("paidWith")}>
          <option value="">—</option>
          <option value="first_state">First State</option>
          <option value="cash">Cash</option>
          <option value="other">Other</option>
        </select>
      </label>
      <label className="text-sm" title="A guess is fine, and you can change it later. Once you list more than this, the real count is used.">
        <span className="block text-brand-ink/60 mb-1">Rough # of listings (optional)</span>
        <input
          className={`${input} w-28`}
          inputMode="numeric"
          value={f.expectedListings}
          onChange={(e) => setF({ ...f, expectedListings: e.target.value.replace(/[^0-9]/g, "") })}
          placeholder="a guess"
        />
      </label>
      <label className="text-sm">
        <span className="block text-brand-ink/60 mb-1">Notes</span>
        <input className={`${input} w-64`} value={f.notes} onChange={set("notes")} placeholder="anything worth remembering" />
      </label>
      <button disabled={busy} className="px-4 py-2 rounded bg-brand-ink text-white text-sm disabled:opacity-50">
        {busy ? "Saving…" : initial ? "Save" : "Add haul"}
      </button>
      {err && <span className="text-sm text-red-700">{err}</span>}
    </form>
  );
}

export function EditHaul({ value, posts = [] }: { value: HaulFormValue; posts?: PostOption[] }) {
  const [open, setOpen] = useState(false);
  return open ? (
    <div className="mt-2">
      <HaulForm initial={value} posts={posts} onDone={() => setOpen(false)} />
    </div>
  ) : (
    <button type="button" className="text-xs underline text-brand-ink/60" onClick={() => setOpen(true)}>
      edit
    </button>
  );
}

const VENUES = ["ebay", "mercari", "poshmark", "depop", "whatnot", "hip", "tes", "fia"];
const VENUE_LABEL: Record<string, string> = { ebay: "eBay", mercari: "Mercari", poshmark: "Poshmark", depop: "Depop", whatnot: "Whatnot", hip: "HipPostcard", tes: "The Ephemeral State (Stripe)", fia: "Found in Alabama (Stripe)" };

export function FeeForm({ fees, buyerPaid }: { fees: Record<string, FeeRule>; buyerPaid: string[] }) {
  const router = useRouter();
  const [f, setF] = useState(() =>
    Object.fromEntries(
      VENUES.map((v) => [
        v,
        {
          pct: String(fees[v]?.pct ?? 0),
          fixed: String(fees[v]?.fixed ?? 0),
          below: fees[v]?.flatUnder ? String(fees[v]!.flatUnder!.below) : "",
          flat: fees[v]?.flatUnder ? String(fees[v]!.flatUnder!.fee) : "",
          buyerPaid: buyerPaid.includes(v),
        },
      ])
    )
  );
  const [msg, setMsg] = useState<string | null>(null);
  const cell = "border rounded px-2 py-1 w-20 text-right";
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        setMsg(null);
        try {
          await post({
            action: "settings",
            settings: {
              fees: Object.fromEntries(
                VENUES.map((v) => [
                  v,
                  {
                    pct: Number(f[v].pct),
                    fixed: Number(f[v].fixed),
                    flatUnder: f[v].below && f[v].flat ? { below: Number(f[v].below), fee: Number(f[v].flat) } : null,
                  },
                ])
              ),
              buyerPaidLabel: VENUES.filter((v) => f[v].buyerPaid),
            },
          });
          setMsg("Saved.");
          router.refresh();
        } catch (x) {
          setMsg(`Failed: ${(x as Error).message}`);
        }
      }}
    >
      <table className="text-sm mb-4">
        <thead>
          <tr className="text-left text-brand-ink/60">
            <th className="py-2 pr-4">Venue</th>
            <th className="py-2 pr-2">% of sale</th>
            <th className="py-2 pr-2">+ per order</th>
            <th className="py-2 pr-2">Flat fee</th>
            <th className="py-2 pr-2">below</th>
            <th className="py-2">Buyer pays label</th>
          </tr>
        </thead>
        <tbody>
          {VENUES.map((v) => {
            const up = (k: string, val: string | boolean) => setF({ ...f, [v]: { ...f[v], [k]: val } });
            return (
              <tr key={v}>
                <td className="py-1 pr-4">{VENUE_LABEL[v]}</td>
                <td className="py-1 pr-2"><input className={cell} value={f[v].pct} onChange={(e) => up("pct", e.target.value)} /></td>
                <td className="py-1 pr-2"><input className={cell} value={f[v].fixed} onChange={(e) => up("fixed", e.target.value)} /></td>
                <td className="py-1 pr-2"><input className={cell} value={f[v].flat} placeholder="—" onChange={(e) => up("flat", e.target.value)} /></td>
                <td className="py-1 pr-2"><input className={cell} value={f[v].below} placeholder="—" onChange={(e) => up("below", e.target.value)} /></td>
                <td className="py-1 text-center"><input type="checkbox" checked={f[v].buyerPaid} onChange={(e) => up("buyerPaid", e.target.checked)} /></td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <button className="px-4 py-2 rounded bg-brand-ink text-white text-sm">Save rates</button>
      {msg && <span className="ml-3 text-sm text-brand-ink/70">{msg}</span>}
    </form>
  );
}

/** On a listing draft: its journal haul, which books haul it came from
 *  (optional) and its own cost. */
export function HaulCostPanel({
  registryItemId,
  hauls,
  acquisitionId,
  unitCost,
  splitCost,
  posts = [],
  haulPostSlug = null,
  haulId = null,
  haulName = null,
}: {
  registryItemId: string;
  hauls: Array<{ id: string; name: string; acquiredOn: string | null; postSlug?: string | null }>;
  acquisitionId: string | null;
  unitCost: number | null;
  splitCost: number | null;
  posts?: PostOption[];
  haulPostSlug?: string | null;
  haulId?: string | null;
  haulName?: string | null;
}) {
  const router = useRouter();
  const [acq, setAcq] = useState(acquisitionId ?? "");
  const [slug, setSlug] = useState(haulPostSlug ?? "");
  const [cost, setCost] = useState(unitCost == null ? "" : unitCost.toFixed(2));
  const [msg, setMsg] = useState<string | null>(null);
  const picked = hauls.find((h) => h.id === acq);
  const notesSlug = slug || picked?.postSlug || "";
  async function save(next: { acquisitionId?: string | null; unitCost?: string | null; haulPostSlug?: string | null }) {
    setMsg(null);
    try {
      await post({ action: "item_cost", ids: [registryItemId], ...next });
      setMsg("Saved.");
      router.refresh();
    } catch (x) {
      setMsg(`Failed: ${(x as Error).message}`);
    }
  }
  return (
    <div className="bg-white border border-brand-ink/15 rounded-lg p-4 text-sm">
      <p className="font-medium mb-2">Haul & cost <span className="font-normal text-brand-ink/50">(optional)</span></p>
      <div className="flex flex-wrap items-end gap-3">
        {posts.length > 0 && (
          <label>
            <span className="block text-brand-ink/60 mb-1">Journal haul</span>
            <JournalSelect
              className="border rounded px-2 py-1.5 max-w-xs"
              posts={posts}
              value={slug}
              emptyLabel="— none —"
              onChange={(s) => {
                setSlug(s);
                save({ haulPostSlug: s || null });
              }}
            />
          </label>
        )}
        <label>
          <span className="block text-brand-ink/60 mb-1">Books haul</span>
          <select
            className="border rounded px-2 py-1.5 max-w-xs"
            value={acq}
            onChange={(e) => {
              setAcq(e.target.value);
              save({ acquisitionId: e.target.value || null });
            }}
          >
            <option value="">{haulId && !acquisitionId && haulName ? `— from journal: ${haulName} —` : "— not tracked —"}</option>
            {hauls.map((h) => (
              <option key={h.id} value={h.id}>
                {h.name}
                {h.acquiredOn ? ` (${h.acquiredOn})` : ""}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="block text-brand-ink/60 mb-1">Its own cost</span>
          <input
            className="border rounded px-2 py-1.5 w-24 text-right"
            inputMode="decimal"
            placeholder={splitCost != null ? `$${splitCost.toFixed(2)}` : "$"}
            value={cost}
            onChange={(e) => setCost(e.target.value)}
            onBlur={() => {
              const next = cost.trim() === "" ? null : cost.replace(/[^0-9.]/g, "");
              if ((next ?? null) !== (unitCost == null ? null : unitCost.toFixed(2))) save({ unitCost: next });
            }}
          />
        </label>
        {msg && <span className="text-brand-ink/60">{msg}</span>}
      </div>
      {notesSlug && (
        <p className="text-xs text-brand-ink/60 mt-2">
          Nifty Private Notes will start with <code>{notesSlug}</code> when this is sent to Nifty.
        </p>
      )}
      <p className="text-xs text-brand-ink/50 mt-2">
        Leave these blank if you don&apos;t know. With no books haul picked, an item with a journal haul counts toward
        the books haul tied to that post. With a haul and no cost of its own, the item gets an even share of the
        haul&apos;s total{splitCost != null ? ` (now $${splitCost.toFixed(2)})` : ""}.{" "}
        <a href="/admin/books/hauls" className="underline">Add a haul</a>
      </p>
    </div>
  );
}
