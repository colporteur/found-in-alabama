// "Send to To-Do" (TODO-1): turns an inbox conversation into a task in Todd's
// To-Do app. The To-Do app keeps the record of which conversation a task came
// from, so nothing is stored here and there is no migration. This app proves
// who it is with the identity token Vercel puts on each production request
// (the same trust as lib/review/vercel-identity.ts, the other way round).

import { getCase } from "./cases";
import { hasShelfItem, itemForCase } from "./case-item";
import { venueName } from "./email-core";
import { todoNotes, todoTitle, type TodoTask } from "./todo-core";

export const TODO_URL = "https://todo-iota-gold-31.vercel.app";

type Answer<T> = ({ ok: true } & T) | { ok: false; error: string };

async function call<T>(token: string | null, path: string, body?: unknown): Promise<Answer<T>> {
  if (!token) return { ok: false, error: "The To-Do app can only be reached from the live site, with OIDC federation on in this project's Vercel settings." };
  try {
    const res = await fetch(`${TODO_URL}/api/fia/inbox-tasks${path}`, {
      method: body ? "POST" : "GET",
      headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(12_000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return { ok: true, ...((await res.json()) as T) };
  } catch (err) {
    console.error("[inbox-todo]", err);
    return { ok: false, error: "Couldn't reach the To-Do app. Try again in a moment." };
  }
}

/** The newest task for one conversation, or every open one that came from the inbox. */
export const todoTasks = (token: string | null, caseId?: string) => call<{ tasks: TodoTask[] }>(token, caseId ? `?ref=${encodeURIComponent(caseId)}` : "");

/** Adds the conversation as a task. If it already has an open one, that one comes back with `already`. */
export async function sendToTodo(token: string | null, caseId: string, opts: { title?: string; dueDate?: string | null }): Promise<Answer<{ task: TodoTask; already: boolean }>> {
  const detail = await getCase(caseId);
  if (!detail) return { ok: false, error: "Case not found." };
  const { c, messages, listing } = detail;
  const item = hasShelfItem(c) ? await itemForCase(c).catch(() => null) : null;
  const about = { id: c.id, venue: c.venue, kind: c.kind, buyer: c.buyerUsername, title: listing?.title ?? c.title };
  const lastInbound = [...messages].reverse().find((m) => m.direction === "in" && m.body?.trim())?.body ?? null;
  const listingUrl = c.venue === "ebay" && c.refType === "listing" && c.refId ? `https://www.ebay.com/itm/${encodeURIComponent(c.refId)}` : null;
  return call(token, "", {
    ref: c.id,
    title: opts.title?.trim().slice(0, 500) || todoTitle(about),
    notes: todoNotes(about, { venueName: venueName(c.venue), lastInbound, bin: item?.bin ?? listing?.sku ?? null, listingUrl }),
    dueDate: opts.dueDate || null,
  });
}
