// Write with Claude (connector side): the tools that let Claude in the Claude
// app write the listing drafts Todd queued with "Send to Claude". Offered only
// on connections where Todd turned listing writing on (/admin/connect).
// The writes are listing_save / listing_revise, which put a draft in Todd's
// Review queue, listing_create_draft, which writes a NEW draft from a chat
// (no photos until Todd adds them), and listing_combine_lot, which merges drafts Todd sent with
// "combine lots" on into one lot draft, and listing_add_to_lot, which adds
// queued pieces to a lot Todd is holding open; nothing here approves, sends to Nifty
// or publishes. The `haul` field (and listing_set_haul) sets a draft's
// journal haul — only when Todd says which haul an item came from.

import { argStr, rawContent, type ToolDef } from "./protocol";
import {
  claudeCategorySpecifics,
  claudeDraftPacket,
  claudeFindCategories,
  claudeFindGuide,
  claudeGuideById,
  claudeStoreShelves,
  claudeLotPhotos,
  claudeMorePhotos,
  claudePool,
  claudePoolAdd,
  claudePoolGroup,
  claudeQueue,
  claudeWritten,
  reviseClaudeWrite,
  saveClaudeWrite,
  allowLotsFromChat,
} from "@/lib/listings/claude";
import { CONDITIONS } from "@/lib/listings/rules";
import { combineLot } from "@/lib/listings/lots";
import { addToLot } from "@/lib/listings/open-lots";
import { completeFixes, fixPhotos, fixQueue, hasOpenFix } from "@/lib/listings/fixes";
import { updateDraft } from "@/lib/listings/drafts";
import { claudeCreateDraft } from "@/lib/listings/claude-create";
import { checkSlug, draftHaul, setDraftHaul } from "@/lib/books/books";
import { findDrafts, setBin, setHaul, setQuantity, setShipping, setWeight, SHIPPING_CHOICES, stopLots, takeBack } from "@/lib/listings/bulk";
import { DRAFT_STATUSES } from "@/lib/listings/drafts";
import { RELIGIOUS_RULE } from "@/lib/rnr/religious";
import { SEARCH_TERMS_RULE } from "@/lib/listings/search-terms";

const HAUL_FIELD = {
  type: "string",
  description:
    "Journal haul slug (e.g. \"paper-patches-talladega-sale\"). Set it ONLY when Todd has told you which haul this item came from — never guess from bins, photos or folder names. \"none\" clears it. Slugs: the hauls tool's journalPosts list. It goes first in the Nifty Private Notes and ties the item to that haul's costs.",
};

/** Pull `haul` out of the tool args. undefined = not sent; null = clear. */
function takeHaul(a: Record<string, unknown>): { rest: Record<string, unknown>; haul: string | null | undefined } {
  if (!("haul" in a)) return { rest: a, haul: undefined };
  const { haul, ...rest } = a;
  const s = haul == null ? "" : String(haul).trim().toLowerCase();
  const value = !s || s === "none" ? null : s;
  checkSlug(value); // fail before anything is written
  return { rest, haul: value };
}

export function listingTools(who: string): ToolDef[] {
  const tools = buildTools(who);
  const save = tools.find((t) => t.name === "listing_save")!;
  const revise = tools.find((t) => t.name === "listing_revise")!;
  revise.inputSchema = { ...save.inputSchema, required: ["draft_id"] };
  // listing_create_draft takes everything listing_save does (minus draft_id)
  // plus where the item and its photos are.
  const create = tools.find((t) => t.name === "listing_create_draft")!;
  const saveProps = { ...((save.inputSchema as { properties: Record<string, unknown> }).properties) };
  delete saveProps.draft_id;
  create.inputSchema = {
    type: "object",
    required: ["title", "description", "condition", "price", "store_category_ids"],
    properties: { ...saveProps, ...((create.inputSchema as { properties: Record<string, unknown> }).properties) },
  };
  return tools;
}

function buildTools(who: string): ToolDef[] {
  return [
    {
      name: "listing_queue",
      title: "Listing drafts waiting for Claude",
      description:
        "The listing drafts Todd sent to Claude to write (oldest first): id, his title hint, where it came from, bin, photo count and any instructions he left. Work through them one at a time with listing_get_draft → (listing_category_specifics) → listing_save.",
      inputSchema: { type: "object", properties: { limit: { type: "number", default: 20 } } },
      run: async (a) => claudeQueue(Math.max(1, Math.min(50, Number(a.limit) || 20))),
    },
    {
      name: "listing_get_draft",
      title: "Get a draft to write",
      description:
        "Everything needed to write one queued draft (or to revise one you wrote that's still in Review — then it also shows the current listing): Todd's instructions, intake facts, the matched Expert Guide(s), the eBay supply snapshot and pricing policy, candidate eBay categories, the store's shelves, the writing rules and the expected fields — followed by the photos. Look at every photo (backs, labels, postmarks) before writing. You may use web search to identify places, makers and dates, but only state as fact what the photos or facts show; hedge anything else.",
      inputSchema: { type: "object", properties: { draft_id: { type: "string" } }, required: ["draft_id"] },
      run: async (a) => {
        const id = argStr(a, "draft_id", 40) ?? "";
        const packet = await claudeDraftPacket(id);
        const h = await draftHaul(id).catch(() => ({ slug: null, title: null }));
        const line = h.slug
          ? `JOURNAL HAUL: ${h.slug}${h.title ? ` (${h.title})` : ""}. Leave it unless Todd says otherwise.`
          : "JOURNAL HAUL: none set. Set one (haul field or listing_set_haul) only if Todd tells you which haul this came from.";
        return rawContent([{ type: "text", text: line }, ...packet]);
      },
    },
    {
      name: "listing_set_haul",
      title: "Set a draft's haul",
      readOnly: false,
      description:
        "Tie a listing draft to the journal haul Todd says it came from (or clear it with \"none\"). Use ONLY when Todd tells you the haul — never guess. Works on any draft, written or not; drafts already sent to Nifty need Todd to update Private Notes there (the result says so). Find slugs with the hauls tool (journalPosts).",
      inputSchema: {
        type: "object",
        required: ["haul"],
        properties: {
          draft_id: { type: "string", description: "One draft" },
          draft_ids: { type: "array", items: { type: "string" }, maxItems: 100, description: "Or several drafts from the same haul" },
          haul: HAUL_FIELD,
        },
      },
      run: async (a) => {
        const { haul } = takeHaul(a);
        if (haul === undefined) throw new Error('Send haul: a journal post slug, or "none" to clear.');
        const ids = [
          ...(Array.isArray(a.draft_ids) ? (a.draft_ids as unknown[]).map(String) : []),
          ...(typeof a.draft_id === "string" ? [a.draft_id] : []),
        ].slice(0, 100);
        if (!ids.length) throw new Error("Send draft_id or draft_ids.");
        const results = [];
        for (const id of ids) {
          try {
            results.push({ draftId: id, ...(await setDraftHaul(id, haul ?? null)) });
          } catch (err) {
            results.push({ draftId: id, error: (err as Error).message });
          }
        }
        return { haul: haul ?? null, results };
      },
    },
    {
      name: "listing_find",
      title: "Find drafts to correct",
      description:
        "Find listing drafts by what Todd remembers: words from the title or the folder they were sent from (e.g. \"scans2\", \"Batch 04\"), status, bin, haul or Claude batch; newest first. Covers every stage, including approved and sent to Nifty. Use it before listing_correct, and tell Todd what matched (how many, from where) when it isn't plainly the set he means.",
      inputSchema: {
        type: "object",
        properties: {
          query: { type: "string", description: "Words that must all appear in the title or the folder / file it came from" },
          status: { type: "string", enum: [...DRAFT_STATUSES], description: "Leave out for everything except discarded" },
          bin: { type: "string", description: "Exact bin / SKU, or \"none\" for drafts with no bin" },
          haul: { type: "string", description: "Journal haul slug, or \"none\" for drafts with no haul" },
          batch: { type: "string", description: "A batch value from listing_queue" },
          days: { type: "number", default: 14, description: "Only drafts added in the last N days (≤ 365)" },
          limit: { type: "number", default: 50, description: "≤ 200. `total` says how many matched in all" },
        },
      },
      run: async (a) => {
        const status = argStr(a, "status", 20) ?? null;
        if (status && !(DRAFT_STATUSES as readonly string[]).includes(status)) throw new Error(`status must be one of ${DRAFT_STATUSES.join(", ")}`);
        return findDrafts({
          query: argStr(a, "query", 200),
          status,
          bin: argStr(a, "bin", 120),
          haul: argStr(a, "haul", 120),
          batch: argStr(a, "batch", 80),
          days: Math.max(1, Math.min(365, Math.round(Number(a.days)) || 14)),
          limit: Math.max(1, Math.min(200, Math.round(Number(a.limit)) || 50)),
        });
      },
    },
    {
      name: "listing_correct",
      title: "Correct drafts Todd sent",
      readOnly: false,
      description:
        "Fix a mistake Todd made when he sent items: wrong or missing haul, bin/SKU, weight, quantity or shipping choice, lots allowed when they shouldn't be (or the reverse), or sent to Claude by mistake (take_back). ONLY when Todd asks for it in this conversation, and only what he asks for. Works on one or many drafts (≤ 200) that aren't in Nifty yet, written or not, approved included; a haul can also be set after that, but Nifty's own Private Notes then need the same fix by hand (the result counts those). Get the ids from listing_find, listing_queue or listing_written; when more than a few drafts change, say how many and which first unless he already said. For title, description, price, category or specifics use listing_revise. Nothing is approved, sent or published.",
      inputSchema: {
        type: "object",
        required: ["draft_ids", "todd_said"],
        properties: {
          draft_ids: { type: "array", items: { type: "string" }, minItems: 1, maxItems: 200 },
          todd_said: { type: "string", description: "Todd's words in this chat that ask for this (quote him briefly)" },
          haul: HAUL_FIELD,
          bin_sku: { type: "string" },
          only_empty: { type: "boolean", default: false, description: "For haul and bin: leave drafts that already have one alone" },
          weight_oz: { type: "number", description: "Package weight in ounces" },
          quantity: { type: "number" },
          shipping: { type: "string", enum: [...SHIPPING_CHOICES], description: "Written drafts only (Review or Approved)" },
          lots: { type: "string", enum: ["allow", "no"], description: "allow = may be combined into lots; no = singles only. Drafts already combined stay a lot" },
          take_back: { type: "boolean", description: "true = take them out of Claude's queue (back to Ready, or Review if written)" },
        },
      },
      run: async (a) => {
        const said = argStr(a, "todd_said", 300);
        if (!said) throw new Error("Quote what Todd said that asks for this correction.");
        const ids = (Array.isArray(a.draft_ids) ? (a.draft_ids as unknown[]).map(String) : []);
        if (!ids.length) throw new Error("Send draft_ids.");
        if (ids.length > 200) throw new Error("At most 200 drafts at a time.");
        // Everything is checked before anything is written.
        const { haul } = takeHaul(a);
        const bin = a.bin_sku === undefined ? undefined : String(a.bin_sku ?? "").trim();
        if (bin === "") throw new Error("bin_sku can't be blank.");
        if (bin && bin.length > 120) throw new Error("That bin is too long.");
        const weight = a.weight_oz === undefined ? undefined : Number(a.weight_oz);
        if (weight !== undefined && !(weight > 0 && weight <= 1120)) throw new Error("weight_oz must be above 0, up to 1120 (70 lb).");
        const qty = a.quantity === undefined ? undefined : Number(a.quantity);
        if (qty !== undefined && !(Number.isInteger(qty) && qty >= 1 && qty <= 999)) throw new Error("quantity must be a whole number, 1 to 999.");
        const shipping = a.shipping === undefined ? undefined : String(a.shipping);
        if (shipping !== undefined && !(SHIPPING_CHOICES as readonly string[]).includes(shipping)) throw new Error(`shipping must be one of ${SHIPPING_CHOICES.join(", ")}`);
        if (a.lots !== undefined && a.lots !== "allow" && a.lots !== "no") throw new Error('lots must be "allow" or "no"');
        if (a.take_back === true && a.lots === "allow") throw new Error("take_back and lots: allow don't go together.");
        const onlyEmpty = a.only_empty === true;
        const out: Record<string, unknown> = { drafts: new Set(ids).size };
        if (haul !== undefined) {
          const r = await setHaul(ids, haul, onlyEmpty);
          out.haul = {
            ...r,
            ...(r.inNifty
              ? { niftyNote: `${r.inNifty} of these are already in Nifty: its Private Notes don't change, and the hourly sync would copy Nifty's haul back. Todd should ${haul ? `put "${haul}" first in Private Notes there` : "clear the haul from Private Notes there"}.` }
              : {}),
            ...(r.tiedByHand ? { booksNote: `${r.tiedByHand} are tied by hand to a different books haul, which still wins for cost. Todd can change that on the draft's page.` } : {}),
          };
        }
        if (bin) out.bin = await setBin(ids, bin, onlyEmpty);
        if (weight !== undefined) out.weight = await setWeight(ids, weight);
        if (qty !== undefined) out.quantity = await setQuantity(ids, qty);
        if (shipping !== undefined) out.shipping = await setShipping(ids, shipping);
        if (a.lots === "allow") out.lots = await allowLotsFromChat(ids, who);
        if (a.lots === "no") out.lots = await stopLots(ids);
        if (a.take_back === true) out.takenBack = await takeBack(ids);
        if (Object.keys(out).length === 1) throw new Error("Say what to correct: haul, bin_sku, weight_oz, quantity, shipping, lots or take_back.");
        return out;
      },
    },
    {
      name: "listing_get_photos",
      title: "More photos of a draft",
      description:
        "The next photos of a draft (up to 6 at a time) when listing_get_draft says it has more than it showed. Ask only when the rest could change the listing — more pages, a back, a postmark, a maker's mark, another piece of a lot.",
      inputSchema: {
        type: "object",
        required: ["draft_id", "from"],
        properties: {
          draft_id: { type: "string" },
          from: { type: "number", description: "First photo number to show (1-based)" },
          count: { type: "number", default: 6, description: "How many (max 6)" },
        },
      },
      run: async (a) => rawContent(await claudeMorePhotos(argStr(a, "draft_id", 40) ?? "", Number(a.from), Number(a.count ?? 6))),
    },
    {
      name: "listing_lot_photos",
      title: "Choose a folder lot's own photos",
      description:
        "Only for a whole-folder lot (listing_get_draft says Todd sent it as one folder, pieces numbered 1–N). eBay shows 24 photos: photo 1 is a numbered overview of every piece; with more than 23 pieces, neighbouring pieces share merged 2–4-up photos (numbered like the overview), only as many as needed. Give the piece numbers that deserve a photo of their own, best first (the most searchable, valuable or best-condition pieces; listing_get_draft says how many can); FIA re-merges the rest. Nothing is published.",
      inputSchema: {
        type: "object",
        required: ["draft_id", "solo"],
        properties: {
          draft_id: { type: "string" },
          solo: { type: "array", items: { type: "number" }, maxItems: 22, description: "Piece numbers (from the overview) that keep their own photo, best first" },
        },
      },
      run: async (a) =>
        claudeLotPhotos(
          argStr(a, "draft_id", 40) ?? "",
          (Array.isArray(a.solo) ? a.solo : []).map(Number).filter(Number.isInteger).slice(0, 22),
          who
        ),
    },
    {
      name: "listing_find_categories",
      title: "Find eBay categories",
      description: "Search the eBay categories this store already lists in, by words (e.g. 'postcard alabama', 'vinyl gospel', 'trade card'). Returns ids for listing_save.",
      inputSchema: { type: "object", properties: { query: { type: "string" } }, required: ["query"] },
      run: async (a) => claudeFindCategories(argStr(a, "query", 120) ?? ""),
    },
    {
      name: "listing_find_guide",
      title: "Find an Expert Guide",
      description:
        "Todd's Expert Guides (title formulas, pricing rules, item-specifics maps by item type). With words: the best-matching guide(s) in full. With no words: the list of all guides. Use a guide by id with listing_get_guide.",
      inputSchema: { type: "object", properties: { query: { type: "string" } } },
      run: async (a) => claudeFindGuide(argStr(a, "query", 200) ?? ""),
    },
    {
      name: "listing_get_guide",
      title: "Get an Expert Guide",
      description: "One Expert Guide by id (from listing_find_guide).",
      inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
      run: async (a) => claudeGuideById(argStr(a, "id", 120) ?? ""),
    },
    {
      name: "listing_category_specifics",
      title: "Item specifics for a category",
      description: "The real eBay item-specific fields for a category id: required / recommended / optional, one or several values, and allowed values where eBay restricts them. Use exact field names and values in listing_save.",
      inputSchema: { type: "object", properties: { category_id: { type: "string" } }, required: ["category_id"] },
      run: async (a) => claudeCategorySpecifics(argStr(a, "category_id", 20) ?? ""),
    },
    {
      name: "listing_combine_lot",
      title: "Combine drafts into a lot",
      readOnly: false,
      description:
        "Only for drafts listing_queue marks combineLots: true, all from the same batch — plus, optionally, pooled pieces waiting in Todd's lot pool (pool_member_ids from listing_pool; check it first). Merges them into ONE lot draft (the first draft id): all photos move onto it, FIA makes a cover from each piece's front as photo 1 and fits every scan into eBay's 24 photos (merging scans into 2–4-up photos only when there are more than fit; up to 60 pieces), and the other drafts are set aside (Todd can split the lot again; pool pieces go back to the pool). Combine when price and shared affinity make market sense — pieces worth more together (same city, theme, maker or series) or too cheap to ship alone; keep anything that sells well by itself separate. Then call listing_get_draft on the lot id and write it with listing_save.",
      inputSchema: {
        type: "object",
        required: ["draft_ids", "reason"],
        properties: {
          draft_ids: { type: "array", items: { type: "string" }, minItems: 1, maxItems: 60, description: "Pieces from this batch, best/most representative first (the lot is built on the first)" },
          pool_member_ids: { type: "array", items: { type: "string" }, maxItems: 59, description: "Pooled pieces from listing_pool (memberId) to include" },
          reason: { type: "string", description: "One or two sentences: why these sell better as a lot (shown to Todd)" },
        },
      },
      run: async (a) => {
        const ids = Array.isArray(a.draft_ids) ? (a.draft_ids as unknown[]).map(String) : [];
        const pool = Array.isArray(a.pool_member_ids) ? (a.pool_member_ids as unknown[]).map(String) : [];
        return combineLot(ids, who, argStr(a, "reason", 600), pool);
      },
    },
    {
      name: "listing_allow_lots",
      title: "Turn on lot combining (Todd asked)",
      readOnly: false,
      description:
        "ONLY when Todd has said in this conversation that these drafts may be combined into lots (e.g. he forgot to tick \"combine lots\" when he sent them). Turns combineLots on for the given drafts — waiting for Claude, or written and still in Review — and puts them in one new batch, so listing_combine_lot and listing_pool_add work on them. Nothing is approved or published, and Todd can split a lot again. Never call it on your own initiative.",
      inputSchema: {
        type: "object",
        required: ["draft_ids", "todd_said"],
        properties: {
          draft_ids: { type: "array", items: { type: "string" }, description: "Draft ids from listing_queue / listing_written" },
          todd_said: { type: "string", description: "Todd's words in this chat that allow it (quote him briefly)" },
        },
      },
      run: async (a) => {
        const ids = Array.isArray(a.draft_ids) ? (a.draft_ids as unknown[]).map(String) : [];
        const said = argStr(a, "todd_said", 300);
        if (!said) throw new Error("Quote what Todd said that allows combining these.");
        const r = await allowLotsFromChat(ids, who);
        return { ...r, note: r.allowed ? "Done. Re-read listing_queue: these now show combineLots: true in one batch." : "None of those drafts can be changed (they must be waiting for Claude or in Review, and not already a lot)." };
      },
    },
    {
      name: "listing_add_to_lot",
      title: "Add pieces to an open lot",
      readOnly: false,
      description:
        "For lots Todd is holding open (listing_queue's openLots). Adds drafts from your queue that belong in that lot: their photos go in piece by piece, FIA rebuilds the cover from every piece's front, the added drafts are set aside (Todd can split the lot again), and the lot closes and comes back to your queue — then write it for all its pieces with listing_get_draft + listing_save. Only add pieces that clearly belong (same theme, series, place, maker or correspondence).",
      inputSchema: {
        type: "object",
        required: ["lot_id", "draft_ids", "reason"],
        properties: {
          lot_id: { type: "string", description: "lotId from listing_queue's openLots" },
          draft_ids: { type: "array", items: { type: "string" }, minItems: 1, maxItems: 22, description: "Drafts from your queue to add" },
          reason: { type: "string", description: "One or two sentences: why these belong in this lot (shown to Todd)" },
        },
      },
      run: async (a) => {
        const ids = Array.isArray(a.draft_ids) ? (a.draft_ids as unknown[]).map(String) : [];
        return addToLot(argStr(a, "lot_id", 64) ?? "", ids, `claude:${who}`, { reason: argStr(a, "reason", 600), byClaude: true });
      },
    },
    {
      name: "listing_pool",
      title: "Todd's lot pool",
      description:
        "The lot pool: lots being formed (pieces, estimated values, Todd's suggested price) and pieces not in a lot yet. 'pooled' pieces are set aside in bin LOTPOOL; 'candidate' pieces are still listed on their own (stale inventory). Text only — cheap to read before deciding lots.",
      inputSchema: { type: "object", properties: {} },
      run: async () => claudePool(),
    },
    {
      name: "listing_pool_add",
      title: "Set a piece aside in the lot pool",
      readOnly: false,
      description:
        "For a queued draft with combineLots: true that would sell better in a lot but has no partner in this batch. Identify it and estimate its value — don't write a listing. Put it into an EXISTING forming lot (group_id from listing_pool) whenever one reasonably fits; start a new one (new_lot_name, with a reason) only when none does, and name it broadly (a theme, not one city or state). Postcards only go with postcards unless the lot allows mixing. The reply says when the lot becomes ready to list.",
      inputSchema: {
        type: "object",
        required: ["draft_id", "identification", "est_value_usd"],
        properties: {
          draft_id: { type: "string" },
          identification: { type: "string", description: "What it is, in a line (maker, place, era)" },
          est_value_usd: { type: "number", description: "What it would sell for on its own" },
          is_postcard: { type: "boolean" },
          group_id: { type: "string" },
          new_lot_name: { type: "string", description: "Broad theme, e.g. 'Linen view postcards, US' or 'St. Louis souvenir brochures'" },
          reason: { type: "string", description: "Required with new_lot_name: why these would sell as a lot" },
          note: { type: "string" },
        },
      },
      run: async (a) => claudePoolAdd(argStr(a, "draft_id", 40) ?? "", a, who),
    },
    {
      name: "listing_pool_group",
      title: "Group lot pool pieces",
      readOnly: false,
      description:
        "Put pool pieces (member ids from listing_pool) into a forming lot (group_id) or a new one (new_lot_name), with a short reason and a suggested lot price. Also use it to merge lots that belong together (move every piece of one into the other; the empty one stops showing). Todd lists lots when he's ready.",
      inputSchema: {
        type: "object",
        required: ["member_ids"],
        properties: {
          member_ids: { type: "array", items: { type: "string" }, minItems: 1, maxItems: 50 },
          group_id: { type: "string" },
          new_lot_name: { type: "string" },
          reason: { type: "string" },
          suggested_price: { type: "number" },
        },
      },
      run: async (a) => claudePoolGroup(a, who),
    },
    {
      name: "listing_written",
      title: "Drafts Claude wrote (in Review)",
      description:
        "Drafts you wrote that are still waiting in Todd's Review queue (not approved yet), newest first, with their flags. You can change any of them with listing_revise until Todd approves it.",
      inputSchema: { type: "object", properties: { limit: { type: "number", default: 30 } } },
      run: async (a) => claudeWritten(Math.max(1, Math.min(50, Number(a.limit) || 30))),
    },
    {
      name: "listing_revise",
      title: "Revise a listing you wrote",
      readOnly: false,
      description:
        "Change a draft you already saved that is still in Review — or any written draft Todd asked you to fix (listing_fixes) — e.g. trim words from a description, fix a title, change the price, condition, category, shelves or specifics. Send only the fields that change; everything else — including any edits Todd made by hand — stays. The same rules run again (cleanup, .87 prices, specifics fitted to the category). Use listing_get_draft first to see the current text. Flags you raised earlier stay on the draft unless you send flags: then your list replaces them, so send every flag that still applies ([] clears them).",
      inputSchema: { type: "object", required: ["draft_id"], properties: {} as Record<string, unknown> },
      run: async (a) => {
        const id = argStr(a, "draft_id", 40) ?? "";
        const { rest, haul } = takeHaul(a);
        const { draft_id: _drop, ...changes } = rest;
        void _drop;
        if (!Object.keys(changes).length && haul === undefined) throw new Error("Send at least one field to change.");
        if (!Object.keys(changes).length) return setDraftHaul(id, haul ?? null);
        const r = await reviseClaudeWrite(id, changes, who);
        return haul === undefined ? r : { ...r, haul: await setDraftHaul(id, haul) };
      },
    },
    {
      name: "listing_fixes",
      title: "Todd's fix requests",
      description:
        "Drafts Todd asked you to fix after you wrote them (before he approves). Each request has his note and the drafts it's for (one note can cover a batch). Work these before new drafts: listing_get_draft, change only what he asked (listing_revise, listing_fix_photos, listing_fix_details), then listing_fix_done with a one-line summary.",
      inputSchema: { type: "object", properties: {} },
      run: async () => ({ requests: await fixQueue() }),
    },
    {
      name: "listing_fix_photos",
      title: "Fix a draft's photos",
      readOnly: false,
      description:
        "For a draft Todd asked you to fix: reorder its photos (order = current photo positions in the order you want; any left out keep their order after them), turn photos (rotate: [{position, turn: 90 clockwise | -90 | 180}]), or take photos off (remove: positions). Turns and removals use the positions as they are BEFORE the reorder. Photos end up numbered 1…n.",
      inputSchema: {
        type: "object",
        required: ["draft_id"],
        properties: {
          draft_id: { type: "string" },
          order: { type: "array", items: { type: "number" } },
          rotate: { type: "array", items: { type: "object", properties: { position: { type: "number" }, turn: { type: "number" } } } },
          remove: { type: "array", items: { type: "number" } },
        },
      },
      run: async (a) =>
        fixPhotos(argStr(a, "draft_id", 40) ?? "", {
          order: Array.isArray(a.order) ? (a.order as unknown[]).map(Number) : undefined,
          rotate: Array.isArray(a.rotate) ? (a.rotate as Array<{ position: number; turn: number }>) : undefined,
          remove: Array.isArray(a.remove) ? (a.remove as unknown[]).map(Number) : undefined,
        }),
    },
    {
      name: "listing_fix_details",
      title: "Fix a draft's bin, quantity, weight or shipping",
      readOnly: false,
      description:
        "For a draft Todd asked you to fix: change the bin/SKU, quantity, package weight (ounces) or eBay shipping profile name. Send only what changes.",
      inputSchema: {
        type: "object",
        required: ["draft_id"],
        properties: {
          draft_id: { type: "string" },
          bin_sku: { type: "string" },
          quantity: { type: "number" },
          weight_oz: { type: "number" },
          shipping_profile: { type: "string" },
        },
      },
      run: async (a) => {
        const id = argStr(a, "draft_id", 40) ?? "";
        if (!(await hasOpenFix(id))) throw new Error("Only for a draft Todd asked you to fix (see listing_fixes).");
        const edit: Record<string, unknown> = {};
        if (typeof a.bin_sku === "string") edit.binSku = a.bin_sku.trim().slice(0, 60) || null;
        if (a.quantity != null) edit.quantity = Math.max(1, Math.min(999, Math.round(Number(a.quantity)) || 1));
        if (a.weight_oz != null) edit.weightOz = Math.max(0.1, Math.min(2000, Number(a.weight_oz) || 0)) || null;
        if (typeof a.shipping_profile === "string") edit.shippingProfile = a.shipping_profile.trim().slice(0, 120) || null;
        if (!Object.keys(edit).length) throw new Error("Send at least one of bin_sku, quantity, weight_oz, shipping_profile.");
        const r = await updateDraft(id, edit);
        if (!r.ok) throw new Error(r.error ?? "Not saved");
        return { ok: true, changed: Object.keys(edit) };
      },
    },
    {
      name: "listing_fix_done",
      title: "Finish a fix request",
      readOnly: false,
      description:
        "Finish Todd's fix request(s) on one draft with a one-line summary of what you changed (or why it didn't apply to this draft). The draft stays in Review; Todd sees a before/after and can accept or undo.",
      inputSchema: {
        type: "object",
        required: ["draft_id", "summary"],
        properties: { draft_id: { type: "string" }, summary: { type: "string" } },
      },
      run: async (a) => {
        const n = await completeFixes(argStr(a, "draft_id", 40) ?? "", argStr(a, "summary", 1000) ?? "", `claude:${who}`);
        return { ok: true, finished: n, note: "Done — it's back in Todd's Review queue with your summary." };
      },
    },
    {
      name: "listing_store_categories",
      title: "Find the store's own shelves",
      description:
        "Todd's eBay store categories (shelves), ranked for a few words about the item (e.g. 'wwii military photograph tennessee'). Returns 'id — path' lines ([AL] = Alabama) and the rule for picking two. Use it before listing_create_draft, and whenever you need shelves for store_category_ids.",
      inputSchema: { type: "object", properties: { query: { type: "string" } }, required: ["query"] },
      run: async (a) => claudeStoreShelves(argStr(a, "query", 300) ?? ""),
    },
    {
      name: "listing_create_draft",
      title: "Create a new draft from a chat",
      readOnly: false,
      description:
        "For an item Todd researched with you in a chat and wants in FIA (one he hasn't sent from the Scans page). Creates a NEW draft with your listing and puts it in Todd's Review queue marked \"Created by Claude\" — the same cleanup and rules as listing_save (title/description cleanup, .87 price endings and floors, real item specifics only, weight and shipping). First pick two store shelves with listing_store_categories and send them as store_category_ids (required here). It has NO photos: Todd adds them on the draft page, and it can't be approved until he does, so say in photo_note which photos to add. Returns the draft id; change it afterwards with listing_revise. Nothing is approved, sent to Nifty or published. Limit 25 a day.",
      inputSchema: {
        type: "object",
        properties: {
          bin: { type: "string", description: "Bin/SKU only if Todd told you where the item is stored" },
          source_note: { type: "string", description: "Where it came from, e.g. \"Oxford AL estate sale, Oct 2026\"" },
          photo_note: { type: "string", description: "Which photos Todd should add and in what order, e.g. \"Batch 02: 10312026–10312026_013, case closed first\"" },
          weight_oz: { type: "number", description: "Packed weight, if known" },
          quantity: { type: "number" },
        },
      },
      run: async (a) => {
        const { rest, haul } = takeHaul(a);
        const r = await claudeCreateDraft(rest, who);
        if (haul === undefined || !r?.draftId) return r;
        return { ...r, haul: await setDraftHaul(String(r.draftId), haul) };
      },
    },
    {
      name: "listing_save",
      title: "Save the written listing",
      readOnly: false,
      description:
        "Save the listing you wrote for a queued draft (first save only; to change it afterwards use listing_revise). FIA cleans the title/description, applies the price rules (.87 endings, floors, Poshmark floor), keeps only item specifics that are real fields for the category, sets weight and shipping profile, and moves the draft to Todd's Review queue. Returns what was saved and any flags. Nothing is approved or published.",
      inputSchema: {
        type: "object",
        required: ["draft_id", "title", "description", "condition", "price"],
        properties: {
          draft_id: { type: "string" },
          haul: HAUL_FIELD,
          title: { type: "string", description: "≤ 80 characters; aim for 70–80" },
          description: { type: "string", description: "Plain text, ≤ 1,400 characters; first paragraph says what it is + a condition sentence" },
          condition: { type: "string", enum: CONDITIONS },
          condition_note: {
            type: "string",
            description:
              "For a single trading card, start with \"Ungraded.\" or the slab's grader, grade and cert (\"PSA 9, cert 12345678.\"), then the wear. FIA reads this to pick eBay's card condition (ungraded: Near Mint or Better / Excellent / Very Good / Poor — say \"crease\", \"heavy wear\" etc. plainly).",
          },
          ebay_category_id: { type: "string" },
          ebay_category_suggestion: { type: "string", description: "Path you'd use if none of the store's categories fits" },
          store_category_ids: { type: "array", items: { type: "string" }, maxItems: 2 },
          religious: { type: "boolean", description: RELIGIOUS_RULE },
          item_specifics: { type: "object", additionalProperties: { anyOf: [{ type: "string" }, { type: "array", items: { type: "string" } }] } },
          price: { type: "number" },
          price_low: { type: "number" },
          price_high: { type: "number" },
          price_rationale: { type: "string" },
          search_broad: {
            type: "string",
            description: `Always send both search fields: they become links Todd clicks to check WorthPoint and eBay sold prices himself. Never open or fetch WorthPoint yourself. ${SEARCH_TERMS_RULE}`,
          },
          search_tight: { type: "string", description: "See search_broad. If a revision changes what the item is, send new ones." },
          confidence: { type: "number", description: "0–1" },
          flags: { type: "array", items: { type: "string" }, description: "Things Todd should check before approving" },
          guides_used: { type: "array", items: { type: "string" } },
          unverified: {
            type: "array",
            description: "Confident words you used that the item itself doesn't show (rule 1d). They stay in the listing; Todd keeps or removes each in Review.",
            items: { type: "object", properties: { words: { type: "string", description: "Exactly as written in the listing" }, basis: { type: "string" } }, required: ["words"] },
          },
          identification: {
            type: "object",
            description: "What the item is, for the price rules and weight",
            properties: {
              identification: { type: "string" },
              kind: { type: "string", enum: ["postcard", "photograph", "ephemera", "book", "magazine", "record", "artwork", "trading_card", "greeting_card", "map", "document", "other"] },
              card_type: { type: "string", enum: ["rppc", "early", "whiteborder", "linen", "chrome", "holiday", "other", "nonpostcard"] },
              era: { type: "string" },
              places: { type: "array", items: { type: "string" } },
              keywords: { type: "array", items: { type: "string" } },
              est_value_usd: { type: "number" },
              notes: { type: "string" },
            },
          },
        },
      },
      run: async (a) => {
        const id = argStr(a, "draft_id", 40) ?? "";
        const { rest, haul } = takeHaul(a);
        const { draft_id: _drop, ...listing } = rest;
        void _drop;
        const r = await saveClaudeWrite(id, listing, who);
        return haul === undefined ? r : { ...r, haul: await setDraftHaul(id, haul) };
      },
    },
  ];
}
