"use client";

// "Send to To-Do" on one conversation: for something Todd can't finish now.
// The conversation stays where it is in the inbox.

import { useEffect, useState } from "react";
import type { TodoTask } from "@/lib/comms/todo-core";

const BTN = "px-3 py-1.5 rounded border disabled:opacity-50";

function dueText(d: string | null): string {
  return d ? ` · due ${new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })}` : "";
}

export function TodoControls({ id, suggested, todoUrl }: { id: string; suggested: string; todoUrl: string }) {
  const [task, setTask] = useState<TodoTask | null>(null);
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState(suggested);
  const [due, setDue] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    let gone = false;
    fetch(`/api/admin/inbox/todo?case=${id}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { tasks?: TodoTask[] } | null) => {
        // Never replaces a task just sent from this page.
        if (!gone && j?.tasks?.[0]) setTask((t) => t ?? j.tasks![0]);
      })
      .catch(() => {});
    return () => {
      gone = true;
    };
  }, [id]);

  async function send() {
    setBusy(true);
    setNote(null);
    try {
      const res = await fetch(`/api/admin/inbox/${id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "todo", title, dueDate: due || null }),
      });
      const j = (await res.json().catch(() => ({}))) as { task?: TodoTask; already?: boolean; error?: string };
      if (!res.ok || !j.task) {
        setNote(j.error ?? "That didn't work.");
        return;
      }
      setTask(j.task);
      setOpen(false);
      if (j.already) setNote("It was already on your list, so nothing was added.");
    } catch {
      setNote("Network problem. Press it again; it won't be added twice.");
    } finally {
      setBusy(false);
    }
  }

  const link = task && (
    <a href={`${todoUrl}/tasks/${task.id}`} target="_blank" rel="noreferrer" className="underline break-words">{task.title}</a>
  );
  return (
    <div className="text-sm space-y-2">
      {task?.status === "open" ? (
        <p className="border border-brand-ink/15 rounded bg-white p-3">
          <span className="font-medium">On your To-Do list</span>
          {dueText(task.dueDate)}: {link}
        </p>
      ) : (
        <>
          {task && <p className="text-brand-ink/60">{task.status === "done" ? "Finished" : "Abandoned"} on your To-Do list: {link}</p>}
          {!open && (
            <button type="button" onClick={() => setOpen(true)} className={`${BTN} border-brand-ink/20 hover:border-brand-ink/50`}>
              Send to To-Do
            </button>
          )}
        </>
      )}
      {open && task?.status !== "open" && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
          className="border border-brand-ink/15 rounded bg-white p-3 space-y-2"
        >
          <label className="block">
            <span className="text-brand-ink/60">Task</span>
            <input value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={500} className="mt-1 w-full border border-brand-ink/20 rounded p-2" />
          </label>
          <label className="block">
            <span className="text-brand-ink/60">Due (optional)</span>
            <input type="date" value={due} onChange={(e) => setDue(e.target.value)} className="mt-1 block border border-brand-ink/20 rounded p-2" />
          </label>
          <p className="text-xs text-brand-ink/60">The message, the bin and a link back here go along in its notes. This conversation stays where it is in the inbox.</p>
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={busy || !title.trim()} className={`${BTN} border-brand-ink bg-brand-ink text-white`}>{busy ? "Adding…" : "Add to my list"}</button>
            <button type="button" disabled={busy} onClick={() => setOpen(false)} className={`${BTN} border-brand-ink/20`}>Cancel</button>
          </div>
        </form>
      )}
      {note && <p className="text-brand-ink/70">{note}</p>}
    </div>
  );
}
