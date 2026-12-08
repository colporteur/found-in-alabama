"use client";

// "Fetch details from eBay": fills in artist, label, speed, author and the
// like for Revelry & Reverence listings, a few at a time, so the product
// pages can show them. One eBay call per listing; can be stopped and
// picked up again later.

import { useEffect, useRef, useState } from "react";

type Status = { remaining: number; total: number };

export default function SpecificsFetcher() {
  const [status, setStatus] = useState<Status | null>(null);
  const [running, setRunning] = useState(false);
  const [done, setDone] = useState(0);
  const [withDetails, setWithDetails] = useState(0);
  const [failed, setFailed] = useState(0);
  const [note, setNote] = useState<string | null>(null);
  const stopRef = useRef(false);

  useEffect(() => {
    fetch("/api/admin/rnr/specifics")
      .then((r) => r.json())
      .then((j) => (j.ok ? setStatus({ remaining: j.remaining, total: j.total }) : setNote(j.error ?? "Could not read the queue.")))
      .catch(() => setNote("Could not read the queue."));
  }, []);

  async function run() {
    stopRef.current = false;
    setRunning(true);
    setNote(null);
    try {
      for (;;) {
        if (stopRef.current) break;
        const r = await fetch("/api/admin/rnr/specifics", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ limit: 10 }) });
        const j = await r.json().catch(() => ({ ok: false, error: "Bad response" }));
        if (!j.ok) {
          setNote(j.error ?? "Something went wrong.");
          break;
        }
        setDone((n) => n + j.fetched);
        setWithDetails((n) => n + j.withDetails);
        setFailed((n) => n + j.failed);
        setStatus({ remaining: j.remaining, total: j.total });
        if (j.quota) {
          setNote("eBay's daily call limit was reached. Run this again tomorrow; it picks up where it stopped.");
          break;
        }
        if (j.failed && j.error) setNote(`Last problem: ${j.error}`);
        if (j.remaining <= 0 || j.fetched + j.failed === 0) break;
      }
    } catch {
      setNote("The connection dropped. Press the button to carry on.");
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="border border-brand-ink/15 rounded-lg p-4 bg-white max-w-prose">
      <p className="text-sm">
        {status
          ? status.remaining > 0
            ? `${status.remaining.toLocaleString()} of ${status.total.toLocaleString()} listings in the store have not been looked up yet.`
            : `All ${status.total.toLocaleString()} listings in the store have been looked up.`
          : "Checking…"}
      </p>
      {(done > 0 || failed > 0) && (
        <p className="text-sm text-brand-ink/70 mt-1">
          This run: {done.toLocaleString()} looked up, {withDetails.toLocaleString()} had details to show
          {failed > 0 && `, ${failed.toLocaleString()} failed`}.
        </p>
      )}
      {note && <p className="text-sm text-red-700 mt-1">{note}</p>}
      <div className="mt-3 flex gap-3">
        <button type="button" onClick={run} disabled={running || !status || status.remaining <= 0} className="btn-primary disabled:opacity-50 disabled:cursor-not-allowed">
          {running ? "Fetching…" : "Fetch details from eBay"}
        </button>
        {running && (
          <button type="button" onClick={() => (stopRef.current = true)} className="text-sm underline">
            Stop after this batch
          </button>
        )}
      </div>
    </div>
  );
}
