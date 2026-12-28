// What "Send to To-Do" writes for an inbox conversation (TODO-1). Pure; see
// todo-core.test.mts. The call to the To-Do app is in todo.ts.

import { decodeEntities } from "@/lib/ebay/entities";

export type TodoTask = { ref: string; id: number; title: string; status: "open" | "done" | "abandoned"; dueDate: string | null };

export type TodoCase = {
  id: string;
  venue: string;
  kind: string;
  buyer: string | null;
  /** The listing's own title when known, otherwise the case's. */
  title: string | null;
};

const clean = (s: string | null | undefined) => decodeEntities(String(s ?? "")).replace(/\s+/g, " ").trim();
const cut = (s: string, max: number) => (s.length <= max ? s : `${s.slice(0, max - 1).trimEnd()}…`);

/** The task's name, starting with what there is to do. Todd can change it before it goes. */
export function todoTitle(c: TodoCase): string {
  const who = clean(c.buyer);
  const about = clean(c.title);
  const on = about ? `: ${about}` : "";
  if (c.kind === "offer") return cut(`Answer ${who ? `${who}'s offer` : "an offer"}${on}`, 200);
  if (c.kind === "buy_offer") return cut(`Answer ${who || "a seller"} (We buy)${on}`, 200);
  if (c.kind === "message" || c.kind === "comment") return cut(`Reply to ${who || "a buyer"}${on}`, 200);
  return cut(about ? `Look into: ${about}` : "Look into an inbox notice", 200);
}

/** Enough to do the job from the phone: what was asked, where the item is, and the way back. */
export function todoNotes(c: TodoCase, x: { venueName: string; lastInbound: string | null; bin: string | null; listingUrl: string | null }): string {
  const said = String(x.lastInbound ?? "").trim();
  const person = c.kind === "buy_offer" ? "seller" : c.kind === "message" || c.kind === "comment" || c.kind === "offer" ? "buyer" : "notice";
  const item = clean(c.title);
  return [
    said ? `From the ${person} (${x.venueName}):\n${cut(said, 2000)}` : `From ${x.venueName}.`,
    [item && `Item: ${item}`, x.bin && `Bin: ${x.bin}`, x.listingUrl && `Listing: ${x.listingUrl}`].filter(Boolean).join("\n"),
    `Conversation: https://www.foundinalabama.com/admin/inbox/${c.id}`,
  ]
    .filter(Boolean)
    .join("\n\n");
}
