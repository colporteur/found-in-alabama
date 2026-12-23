// Per-invoice choices Todd makes on the invoice print screen (Dec 23, 2026):
// second label on or off, hand-picked "More from the same shelf" items, a
// short note to the buyer, and where the haul story line points. Kept in the
// browser on the computer he prints from (his choice), so no database here.

import type { Page2Item } from "./invoice-page2-core";

/** "haul" = the item's own journal post when FIA knows it, else the general
 *  journal page. "general" = always the general page. "off" = no line. */
export type StoryMode = "haul" | "general" | "off";
export const STORY_MODES: readonly StoryMode[] = ["haul", "general", "off"];

/** Which store's "We buy" line prints; "off" = none. */
export type WeBuyChoice = "fia" | "tes" | "rnr" | "off";
const WE_BUY_CHOICES: readonly WeBuyChoice[] = ["fia", "tes", "rnr", "off"];

export type InvoiceOptions = {
  /** Unset = automatic (lib/shop/invoice-webuy.ts). */
  weBuy?: WeBuyChoice;
  /** Second label for this package; unset = follow the toolbar box. */
  page2?: boolean;
  /** Hand-picked shelf items, in order; empty slots fill automatically. */
  picks?: Page2Item[];
  note?: string;
  /** Unset = follow the toolbar. */
  story?: StoryMode;
};

export const PICK_LIMIT = 4;
export const NOTE_MAX = 240;
const KEEP = 300;

/** Pure: saved options, with anything malformed dropped. */
export function cleanOptions(raw: unknown): Record<string, InvoiceOptions> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, InvoiceOptions> = {};
  for (const [id, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!v || typeof v !== "object") continue;
    const o = v as Record<string, unknown>;
    const c: InvoiceOptions = {};
    if (typeof o.page2 === "boolean") c.page2 = o.page2;
    if (typeof o.note === "string" && o.note) c.note = o.note.slice(0, NOTE_MAX);
    if (STORY_MODES.includes(o.story as StoryMode)) c.story = o.story as StoryMode;
    if (WE_BUY_CHOICES.includes(o.weBuy as WeBuyChoice)) c.weBuy = o.weBuy as WeBuyChoice;
    if (Array.isArray(o.picks)) {
      const picks = (o.picks as Page2Item[]).filter((p) => p && typeof p.id === "string" && typeof p.title === "string").slice(0, PICK_LIMIT);
      if (picks.length) c.picks = picks;
    }
    if (Object.keys(c).length) out[id] = c;
  }
  return out;
}

/** Pure: change one package's options (undefined clears a choice). The
 *  package changed last moves to the end; the oldest fall off. */
export function withOption(all: Record<string, InvoiceOptions>, id: string, patch: Partial<InvoiceOptions>): Record<string, InvoiceOptions> {
  const { [id]: before, ...rest } = all;
  const merged = cleanOptions({ [id]: { ...before, ...patch } });
  return Object.fromEntries([...Object.entries(rest), ...Object.entries(merged)].slice(-KEEP));
}

/** Pure: what the second label lists: picks still for sale, then the
 *  automatic choices in the slots left over. */
export function mergePicks(picks: Page2Item[], auto: Page2Item[], sold: ReadonlySet<string>, limit = PICK_LIMIT): Page2Item[] {
  const kept = picks.filter((p) => !p.id || !sold.has(p.id));
  const ids = new Set(kept.map((p) => p.id));
  return [...kept, ...auto.filter((a) => !a.id || (!ids.has(a.id) && !sold.has(a.id)))].slice(0, limit);
}

/** Pure: the "We buy" line to print: Todd's choice, else the automatic one.
 *  `lines` holds only stores whose buying switch is on, so a saved choice
 *  for a store that has since stopped buying prints nothing. */
export function chosenWeBuy<T extends { site: string }>(choice: WeBuyChoice | undefined, auto: T | null | undefined, lines: readonly T[]): T | null {
  if (!choice) return auto ?? null;
  return choice === "off" ? null : lines.find((l) => l.site === choice) ?? null;
}

export type StoryLine = { slug: string | null; head: string; rest: string };

/** Pure: the one journal post every line of the package came from, or null
 *  (unknown, not published, or more than one haul). */
export function packageHaul(slugs: Array<string | null | undefined>, published: ReadonlySet<string>): string | null {
  const s = slugs[0];
  return s && published.has(s) && slugs.every((x) => x === s) ? s : null;
}

/** Pure: the haul story line. The haul's name and town are never printed;
 *  only the QR code leads there. */
export function storyLine(mode: StoryMode, haul: string | null, items: number): StoryLine | null {
  if (mode === "off") return null;
  if (mode === "haul" && haul) {
    return {
      slug: haul,
      head: `Want to learn more about how your ${items === 1 ? "item was" : "items were"} found?`,
      rest: `Scan for the story behind ${items === 1 ? "it" : "them"}, or see all our finds at`,
    };
  }
  return { slug: null, head: "Want to learn more about how we find things?", rest: "Scan for the stories behind the items we find, or visit" };
}

export const JOURNAL_URL = "https://www.foundinalabama.com/journal";
export const JOURNAL_SHOWN = "foundinalabama.com/journal";
