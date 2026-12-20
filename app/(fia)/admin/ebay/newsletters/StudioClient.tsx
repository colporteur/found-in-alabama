"use client";

// Interactive parts of the newsletter studio: the "start a draft" button and
// the editor. Every change goes through POST /api/admin/ebay/newsletters.

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";

const SUBJECT_MAX = 70;
const MESSAGE_MAX = 1000;

async function post(body: Record<string, unknown>) {
  const res = await fetch("/api/admin/ebay/newsletters", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return (await res.json()) as { ok: boolean; id?: string; error?: string; status?: string; problems?: { field: string; text: string }[] };
}

export function NewDraftButton({ type, haulSlug, label }: { type: string; haulSlug?: string; label: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="inline-flex items-center gap-2">
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          const r = await post({ action: "create", type, haulSlug });
          if (r.ok && r.id) router.push(`/admin/ebay/newsletters/${r.id}`);
          else {
            setError(r.error ?? "Could not start a draft.");
            setBusy(false);
          }
        }}
        className="text-xs font-medium px-3 py-1.5 rounded bg-brand-ink text-white hover:bg-brand-ink/85 disabled:opacity-50"
      >
        {busy ? "Working…" : label}
      </button>
      {error && <span className="text-xs text-red-700">{error}</span>}
    </span>
  );
}

export type EditorCandidate = { itemId: string; title: string; price: string | null; imageUrl: string | null; justIn: boolean };

export type EditorProps = {
  id: string;
  type: string;
  status: string;
  subject: string;
  message: string;
  audienceCodes: string[];
  itemIds: string[];
  categoryId: string | null;
  /** datetime-local value, US Central */
  scheduleLocal: string;
  candidates: EditorCandidate[];
  audiences: { code: string; name: string }[];
  categories: { id: string; name: string }[];
  maxItems: number;
  problems: { field: string; text: string }[];
};

/** "2026-12-22T10:00" as US Central → ISO. Central is UTC-6 in winter, UTC-5 in summer. */
function centralToIso(local: string): string | null {
  if (!local) return null;
  const guess = new Date(`${local}:00Z`);
  if (isNaN(guess.getTime())) return null;
  for (const offset of [6, 5]) {
    const d = new Date(guess.getTime() + offset * 3_600_000);
    const shown = d.toLocaleString("sv-SE", { timeZone: "America/Chicago" }).replace(" ", "T").slice(0, 16);
    if (shown === local) return d.toISOString();
  }
  return new Date(guess.getTime() + 6 * 3_600_000).toISOString();
}

export function NewsletterEditor(p: EditorProps) {
  const router = useRouter();
  const editable = p.status === "draft" || p.status === "failed";
  const [subject, setSubject] = useState(p.subject);
  const [message, setMessage] = useState(p.message);
  const [audience, setAudience] = useState<string[]>(p.audienceCodes);
  const [itemIds, setItemIds] = useState<string[]>(p.itemIds);
  const [categoryId, setCategoryId] = useState(p.categoryId ?? "");
  const [schedule, setSchedule] = useState(p.scheduleLocal);
  const [problems, setProblems] = useState(p.problems);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [find, setFind] = useState("");
  const [shown, setShown] = useState(60);

  const byId = useMemo(() => new Map(p.candidates.map((c) => [c.itemId, c])), [p.candidates]);
  // Every word typed must be in the title. Chosen items always stay in view.
  const matches = useMemo(() => {
    const words = find.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return p.candidates;
    return p.candidates.filter((c) => {
      const t = c.title.toLowerCase();
      return words.every((w) => t.includes(w));
    });
  }, [find, p.candidates]);
  const touch = () => {
    setDirty(true);
    setConfirming(false);
    setNote(null);
  };

  async function save(): Promise<boolean> {
    setBusy("save");
    const r = await post({
      action: "save",
      id: p.id,
      subject,
      message,
      audienceCodes: audience,
      itemIds,
      categoryId: categoryId || null,
      scheduleAt: centralToIso(schedule),
    });
    setBusy(null);
    if (!r.ok) {
      setNote(r.error ?? "Could not save.");
      return false;
    }
    setProblems(r.problems ?? []);
    setDirty(false);
    setNote("Saved.");
    return (r.problems ?? []).length === 0;
  }

  async function schedule_() {
    setBusy("schedule");
    const r = await post({ action: "schedule", id: p.id });
    setBusy(null);
    setConfirming(false);
    if (r.ok) {
      router.refresh();
      setNote("Scheduled on eBay.");
    } else {
      setProblems(r.problems ?? []);
      setNote(r.error ?? "eBay did not take it.");
      router.refresh();
    }
  }

  async function cancel() {
    setBusy("cancel");
    const r = await post({ action: "cancel", id: p.id });
    setBusy(null);
    setNote(r.ok ? "Cancelled on eBay. It is a draft again." : r.error ?? "Could not cancel.");
    router.refresh();
  }

  const toggleItem = (id: string) => {
    touch();
    setItemIds((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : cur.length >= p.maxItems ? cur : [...cur, id]));
  };

  const input = "w-full border border-brand-ink/25 rounded px-3 py-2 text-sm bg-white disabled:bg-brand-paper";

  return (
    <div className="space-y-6">
      {problems.length > 0 && editable && (
        <div className="border-l-4 border-amber-400 bg-amber-50 p-4 rounded text-sm">
          <p className="font-medium mb-1">Before this can be scheduled:</p>
          <ul className="list-disc ml-5 space-y-0.5">
            {problems.map((x, i) => (
              <li key={i}>{x.text}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="bg-white border border-brand-ink/15 rounded-lg p-5 space-y-4">
        <label className="block">
          <span className="flex justify-between text-sm font-medium mb-1">
            Subject
            <span className={subject.length > SUBJECT_MAX ? "text-red-700" : "text-brand-ink/50"}>
              {subject.length}/{SUBJECT_MAX}
            </span>
          </span>
          <input className={input} value={subject} disabled={!editable} onChange={(e) => { setSubject(e.target.value); touch(); }} />
        </label>
        <label className="block">
          <span className="flex justify-between text-sm font-medium mb-1">
            Message
            <span className={message.length > MESSAGE_MAX ? "text-red-700" : "text-brand-ink/50"}>
              {message.length}/{MESSAGE_MAX}
            </span>
          </span>
          <textarea className={input} rows={9} value={message} disabled={!editable} onChange={(e) => { setMessage(e.target.value); touch(); }} />
          <span className="text-xs text-brand-ink/50">Plain text. No website addresses, phone numbers or email addresses.</span>
        </label>

        <div className="grid md:grid-cols-2 gap-4">
          <div>
            <p className="text-sm font-medium mb-1">Goes to</p>
            {p.audiences.map((a) => (
              <label key={a.code} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  disabled={!editable}
                  checked={audience.includes(a.code)}
                  onChange={() => { touch(); setAudience((cur) => (cur.includes(a.code) ? cur.filter((x) => x !== a.code) : [...cur, a.code])); }}
                />
                {a.name}
              </label>
            ))}
          </div>
          <label className="block">
            <span className="block text-sm font-medium mb-1">Send time (US Central)</span>
            <input type="datetime-local" className={input} value={schedule} disabled={!editable} onChange={(e) => { setSchedule(e.target.value); touch(); }} />
            <span className="text-xs text-brand-ink/50">At least 24 hours from now.</span>
          </label>
        </div>

        {p.type === "WELCOME" && (
          <label className="block">
            <span className="block text-sm font-medium mb-1">Show items from this store category</span>
            <select className={input} value={categoryId} disabled={!editable} onChange={(e) => { setCategoryId(e.target.value); touch(); }}>
              <option value="">Choose…</option>
              {p.categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <span className="text-xs text-brand-ink/50">eBay picks the items itself, highest priced first, so recreates are not shown as new.</span>
          </label>
        )}
      </div>

      {p.maxItems > 0 && (
        <div className="bg-white border border-brand-ink/15 rounded-lg p-5">
          <div className="flex items-baseline justify-between mb-3">
            <p className="text-sm font-medium">
              Items shown ({itemIds.length} of {p.maxItems})
            </p>
            <p className="text-xs text-brand-ink/50">In the order chosen. Tick to add or remove.</p>
          </div>
          {itemIds.length > 0 && (
            <ol className="text-sm mb-4 list-decimal ml-5 space-y-0.5">
              {itemIds.map((id) => (
                <li key={id}>
                  {byId.get(id)?.title ?? id} <span className="text-brand-ink/50">{byId.get(id)?.price ? `$${byId.get(id)!.price}` : ""}</span>
                </li>
              ))}
            </ol>
          )}
          <div className="flex flex-wrap items-center gap-3 mb-3">
            <input
              className="border border-brand-ink/25 rounded px-3 py-1.5 text-sm bg-white w-64"
              placeholder="Find by words in the title"
              value={find}
              onChange={(e) => { setFind(e.target.value); setShown(60); }}
            />
            <span className="text-xs text-brand-ink/60">
              {find ? `${matches.length} of ${p.candidates.length} match` : `${p.candidates.length} listings from this haul`} · showing{" "}
              {Math.min(shown, matches.length)} · Just in first, then highest price
            </span>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-5 gap-3 max-h-[32rem] overflow-auto">
            {matches.slice(0, shown).map((c) => {
              const on = itemIds.includes(c.itemId);
              return (
                <button
                  key={c.itemId}
                  type="button"
                  disabled={!editable}
                  onClick={() => toggleItem(c.itemId)}
                  className={`text-left border rounded-lg p-2 text-xs ${on ? "border-brand-ink bg-brand-yellow/25" : "border-brand-ink/15 bg-white"}`}
                >
                  {c.imageUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={c.imageUrl} alt="" loading="lazy" className="w-full aspect-square object-cover mb-1" />
                  )}
                  <span className="line-clamp-2">{c.title}</span>
                  <span className="flex justify-between mt-1 text-brand-ink/60">
                    <span>{c.price ? `$${c.price}` : ""}</span>
                    <span className={c.justIn ? "" : "text-amber-700"}>{c.justIn ? "Just in" : "Older stock"}</span>
                  </span>
                </button>
              );
            })}
          </div>
          {matches.length > shown && (
            <button
              type="button"
              onClick={() => setShown((n) => n + 120)}
              className="mt-3 text-sm font-medium px-4 py-2 rounded border border-brand-ink/30 hover:bg-brand-yellow/30"
            >
              Show more ({matches.length - shown} not shown)
            </button>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        {editable && (
          <>
            <button type="button" disabled={!!busy} onClick={save} className="text-sm font-medium px-4 py-2 rounded border border-brand-ink/30 hover:bg-brand-yellow/30 disabled:opacity-50">
              {busy === "save" ? "Saving…" : "Save and check"}
            </button>
            {!confirming ? (
              <button
                type="button"
                disabled={!!busy}
                onClick={async () => {
                  if (await save()) setConfirming(true);
                }}
                className="text-sm font-medium px-4 py-2 rounded bg-brand-ink text-white hover:bg-brand-ink/85 disabled:opacity-50"
              >
                Approve and schedule…
              </button>
            ) : (
              <span className="flex flex-wrap items-center gap-3 border border-brand-ink rounded-lg px-4 py-2 bg-brand-yellow/25 text-sm">
                This creates the newsletter on eBay to send at {schedule.replace("T", " ")} Central to {audience.join(", ")}.
                <button type="button" disabled={!!busy || dirty} onClick={schedule_} className="font-medium px-3 py-1.5 rounded bg-brand-ink text-white disabled:opacity-50">
                  {busy === "schedule" ? "Sending to eBay…" : "Yes, schedule it"}
                </button>
                <button type="button" onClick={() => setConfirming(false)} className="underline">
                  Not yet
                </button>
              </span>
            )}
          </>
        )}
        {p.status === "scheduled" && (
          <button type="button" disabled={!!busy} onClick={cancel} className="text-sm font-medium px-4 py-2 rounded border border-red-700 text-red-700 hover:bg-red-50 disabled:opacity-50">
            {busy === "cancel" ? "Cancelling…" : "Cancel it on eBay"}
          </button>
        )}
        {note && <span className="text-sm text-brand-ink/70">{note}</span>}
      </div>
    </div>
  );
}
