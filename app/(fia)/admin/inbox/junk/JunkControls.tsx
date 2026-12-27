"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { CaseJunk } from "@/lib/comms/junk";

const BTN = "px-3 py-1.5 rounded border text-sm disabled:opacity-50";

async function post(url: string, body: unknown): Promise<{ error?: string; putBack?: number; cleared?: number }> {
  try {
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = (await res.json().catch(() => ({}))) as { error?: string; putBack?: number; cleared?: number };
    return res.ok ? j : { error: j.error ?? "That didn't work." };
  } catch {
    return { error: "Network problem. Reload to see where this stands." };
  }
}

/** On one case: mark it as junk, or undo that. */
export function JunkControls({ id, junk }: { id: string; junk: CaseJunk | null }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function act(action: "junk" | "not_junk") {
    setBusy(true);
    setErr(null);
    const j = await post(`/api/admin/inbox/${id}`, { action });
    if (j.error) setErr(j.error);
    router.refresh();
    setBusy(false);
  }
  return (
    <div className="text-sm space-y-2">
      {junk ? (
        <div className="border border-brand-ink/15 rounded bg-white p-3">
          <p>
            <span className="font-medium">{junk.marked ? "Marked as junk." : "Filed by a junk filter."}</span>{" "}
            {junk.pattern && junk.ruleOn ? (
              <>From now on this goes straight to Activity: <code className="break-words">{junk.pattern}</code></>
            ) : junk.pattern ? (
              "Its filter is off."
            ) : (
              "Only this one was filed; others like it will still show. It is kept as an example for Claude."
            )}
          </p>
          <button type="button" disabled={busy} onClick={() => act("not_junk")} className={`${BTN} mt-2 border-brand-ink/20 hover:border-brand-ink/50`}>Not junk</button>
        </div>
      ) : (
        <button type="button" disabled={busy} onClick={() => act("junk")} className={`${BTN} border-red-700/40 text-red-700 hover:border-red-700`}>{busy ? "Filing…" : "Junk"}</button>
      )}
      {err && <p className="text-red-700">{err}</p>}
    </div>
  );
}

/** On the filters page: one filter's switch. */
export function RuleSwitch({ id, status }: { id: string; status: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  async function set(next: "on" | "off" | "dismissed") {
    setBusy(true);
    const j = await post("/api/admin/inbox/junk", { id, status: next });
    setNote(j.error ?? (j.putBack ? `${j.putBack} put back; emails return on the next check.` : j.cleared ? `${j.cleared} cleared from Needs reply.` : null));
    router.refresh();
    setBusy(false);
  }
  return (
    <span className="flex flex-wrap items-center gap-2 mt-2">
      {status !== "on" && <button type="button" disabled={busy} onClick={() => set("on")} className={`${BTN} border-brand-ink bg-brand-ink text-white`}>Turn on</button>}
      {status === "on" && <button type="button" disabled={busy} onClick={() => set("off")} className={`${BTN} border-brand-ink/20 hover:border-brand-ink/50`}>Turn off and put back</button>}
      {status === "suggested" && <button type="button" disabled={busy} onClick={() => set("dismissed")} className={`${BTN} border-brand-ink/20 hover:border-brand-ink/50`}>Dismiss</button>}
      {note && <span className="text-brand-ink/60">{note}</span>}
    </span>
  );
}
