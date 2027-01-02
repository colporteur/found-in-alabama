// Nifty bridge, FIA side (Phase LIST-3).
//
// Approved drafts are handed to the "Send approved to Nifty" button in the
// FIA Nifty Sync Chrome extension, which creates each one as a Nifty DRAFT
// (inventory.saveAsDraftV2) from Todd's signed-in Nifty tab — no "Generate",
// no credits, nothing published. Nifty's fixed per-marketplace settings
// (shipping, returns, payment, Mercari/Depop/Whatnot shipping, Poshmark size,
// venue categories) are copied from a TEMPLATE item: an existing Nifty
// listing of the same kind.
//
// This module: the template map (app_settings "niftyTemplates"), which
// template a draft uses, the queue the extension reads, and recording what
// came back.

import { db } from "@/db";
import { sql } from "drizzle-orm";
import { planWeight } from "./weight";
import { ebayRoadSql, ebaySettings } from "@/lib/ebay/publish-settings";

type Row = Record<string, unknown>;
async function rows(q: ReturnType<typeof sql>): Promise<Row[]> {
  const res = (await db.execute(q)) as { rows?: Row[] };
  return res.rows ?? [];
}

export const TEMPLATE_KEYS = [
  "postcard",
  "photo",
  "paper_envelope",
  "paper_calculated",
  "book",
  "media",
  "general",
] as const;
export type TemplateKey = (typeof TEMPLATE_KEYS)[number];

export const TEMPLATE_LABELS: Record<TemplateKey, string> = {
  postcard: "Postcards (Standard Envelope)",
  photo: "Photos / RPPC (Standard Envelope)",
  paper_envelope: "Small paper & ephemera (Standard Envelope)",
  paper_calculated: "Larger paper & ephemera (calculated shipping)",
  book: "Books (Media Mail)",
  media: "Records, CDs, DVDs, tapes (Media Mail)",
  general: "Everything else (calculated shipping)",
};

/** Picked Oct 8 2026 from live listings that are on all five venues. */
export const DEFAULT_TEMPLATES: Record<TemplateKey, string> = {
  postcard: "16ac8099-ee60-460d-9f15-db1495288754", // Marbledge, East Dorset VT postcard
  photo: "9a006a95-586d-470d-8cf6-c27c3d8ca1f0", // RPPC baby studio portrait
  paper_envelope: "cc781110-9437-44f9-bd3e-e3ca96b3bcf9", // 1938 valentine card
  paper_calculated: "2da6b784-370b-4208-a884-5c90f954162f", // 1947 St Bernard church bulletin
  // Dec 19 2026: the Ohatchee cookbook (eb6cbd53…) sold, and drafts built from a
  // template on no venue reached Nifty with no venues and couldn't be opened.
  book: "8c0f49d4-8eb5-468b-89c6-0bee5df3077e", // Strong Family Histories Vol. V (Media Mail, all five venues)
  media: "aa70009c-768e-4f4c-9b8f-35e8986cb005", // Jerry Reed 45
  general: "4bd099e6-b941-45ca-8f58-a75a4999287a", // 1976 Exxon bicentennial piece
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Accepts a Nifty item id or an app.nifty.ai/inventory/edit/<id> link. */
export function niftyIdFrom(v: unknown): string | null {
  const m = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i.exec(String(v ?? ""));
  return m && UUID.test(m[1]) ? m[1].toLowerCase() : null;
}

export function parseTemplates(raw: unknown): Record<TemplateKey, string> {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const out = { ...DEFAULT_TEMPLATES };
  for (const k of TEMPLATE_KEYS) {
    const id = niftyIdFrom(r[k]);
    if (id) out[k] = id;
  }
  return out;
}

export async function niftyTemplates(): Promise<Record<TemplateKey, string>> {
  const [r] = await rows(sql`SELECT value FROM app_settings WHERE key = 'niftyTemplates'`);
  return parseTemplates(r?.value ?? null);
}

export async function saveNiftyTemplates(raw: unknown): Promise<Record<TemplateKey, string>> {
  const t = parseTemplates(raw);
  await db.execute(sql`
    INSERT INTO app_settings (key, value, updated_at) VALUES ('niftyTemplates', ${JSON.stringify(t)}::jsonb, now())
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`);
  return t;
}

/** Which template fits a draft: by what the item is, then how it ships. */
export function pickTemplateKey(i: { kind?: string | null; categoryPath?: string | null; shippingProfile?: string | null; title?: string | null }): TemplateKey {
  const kind = (i.kind ?? "").toLowerCase();
  const path = (i.categoryPath ?? "").toLowerCase();
  const title = (i.title ?? "").toLowerCase();
  const ship = (i.shippingProfile ?? "").toLowerCase();
  // Records, CDs and DVDs first: they ship Media Mail too, but belong on the
  // media template (Dec 19 2026: LP lots went out on the book template).
  if (kind === "record" || /^(music|movies)/.test(path)) return "media";
  if (kind === "book" || kind === "magazine" || /^books/.test(path) || ship === "media") return "book";
  if (kind === "postcard" || /postcard/.test(path)) {
    return /\brppc\b|real photo/.test(title) ? "photo" : "postcard";
  }
  if (kind === "photograph" || /photographic images/.test(path)) return ship === "envelope" ? "photo" : "paper_calculated";
  if (["ephemera", "greeting_card", "map", "document", "trading_card"].includes(kind) || /collectibles > paper/.test(path)) {
    return ship === "envelope" ? "paper_envelope" : "paper_calculated";
  }
  if (ship === "envelope") return "paper_envelope";
  return "general";
}

export type NiftyQueueItem = {
  draftId: string;
  templateKey: TemplateKey;
  templateId: string;
  title: string;
  description: string;
  condition: string;
  conditionNote: string | null;
  price: number;
  venuePrices: Record<string, number> | null;
  quantity: number;
  sku: string | null;
  /** Pieces combined into this lot, or null for a single item (for label printing). */
  lotOf: number | null;
  privateNotes: string;
  photos: string[];
  ebayCategoryPath: string | null;
  itemSpecifics: Record<string, string | string[]>;
  storeCategoryIds: string[];
  /** Shipping weight: Todd's, else the writer's assumption; null = keep the template's. */
  weightOz: number | null;
  weightSource: "given" | "assumed" | null;
  shippingProfile: string | null;
  /** A listed lot reopened to add a piece (lib/listings/reopen.ts): edit THIS
   *  Nifty item in place instead of making a new one. */
  editNiftyId?: string;
};

/** Pure: Depop counts every "#…" in a description as a hashtag and refuses
 *  more than 5 ("Use a maximum of 5 hashtags…"). Card lots list card numbers
 *  ("Canseco #389, Ryan #13…"), so the shared Nifty description says
 *  "No. 389" instead; any other "#word" loses its "#". Titles keep "#". */
export function hashtagFreeDescription(text: string): string {
  return String(text ?? "")
    .replace(/#\s?(\d[\w/-]*)/g, "No. $1")
    .replace(/#(?=[A-Za-z])/g, "");
}

/** Pure: the Nifty "Private Notes" for a draft. The journal haul slug goes
 *  FIRST: the Nifty capture reads only the first word of Private Notes to
 *  tie the item to its haul post (lib/posts-slugs.ts). Then the FIA draft
 *  id and the bin. */
export function niftyPrivateNotes(draftId: string, binSku: string | null, haulSlug: string | null): string {
  const parts: string[] = [];
  const slug = (haulSlug ?? "").trim().toLowerCase();
  if (/^[a-z0-9-]+$/.test(slug)) parts.push(slug);
  parts.push(`FIA ${String(draftId).slice(0, 8)}`);
  if (binSku) parts.push(`SKU: ${binSku}`);
  return parts.join(" | ");
}

/** Approved drafts not yet in Nifty, oldest first. */
export async function niftyQueue(limit = 300): Promise<NiftyQueueItem[]> {
  const templates = await niftyTemplates();
  // Drafts taking the straight-to-eBay road (single cards by default) stay out.
  const road = ebayRoadSql(await ebaySettings());
  const found = await rows(sql`
    SELECT d.*, (SELECT json_agg(p.url ORDER BY p.position) FROM draft_photos p
                 WHERE p.draft_id = d.id AND p.uploaded_at IS NOT NULL AND p.position < 1000) AS photo_urls,
           (SELECT COALESCE(r.haul_post_slug, ha.post_slug) FROM registry_items r
              LEFT JOIN acquisitions ha ON ha.id = r.acquisition_id
             WHERE r.id = d.registry_item_id) AS haul_slug
    FROM listing_drafts d
    WHERE d.status = 'approved' AND d.nifty_item_id IS NULL AND NOT ${road}
    ORDER BY d.approved_at NULLS LAST, d.created_at
    LIMIT ${limit}`);
  return found.map((d) => queueItemFromRow(d, templates));
}

/** Approved rewrites of reopened listings (lib/listings/reopen.ts): each one
 *  edits its existing Nifty item. Only extensions that ask for them get them
 *  (an older extension would make a second listing). */
export async function niftyEditQueue(limit = 50): Promise<NiftyQueueItem[]> {
  const templates = await niftyTemplates();
  const found = await rows(sql`
    SELECT d.*, (SELECT json_agg(p.url ORDER BY p.position) FROM draft_photos p
                 WHERE p.draft_id = d.id AND p.uploaded_at IS NOT NULL AND p.position < 1000) AS photo_urls,
           (SELECT COALESCE(r.haul_post_slug, ha.post_slug) FROM registry_items r
              LEFT JOIN acquisitions ha ON ha.id = r.acquisition_id
             WHERE r.id = d.registry_item_id) AS haul_slug
    FROM listing_drafts d
    WHERE d.status = 'approved' AND d.nifty_item_id IS NOT NULL AND d.ai_meta ? 'reopen'
    ORDER BY d.approved_at NULLS LAST, d.created_at
    LIMIT ${limit}`);
  return found.map((d) => ({ ...queueItemFromRow(d, templates), editNiftyId: String(d.nifty_item_id) }));
}

/** One draft in the same shape (for direct eBay publishing, Phase 3e). */
export async function queueItemForDraft(draftId: string): Promise<(NiftyQueueItem & { ebayCategoryId: string | null; status: string; aiMeta: Record<string, unknown> }) | null> {
  const templates = await niftyTemplates();
  const [d] = await rows(sql`
    SELECT d.*, (SELECT json_agg(p.url ORDER BY p.position) FROM draft_photos p
                 WHERE p.draft_id = d.id AND p.uploaded_at IS NOT NULL AND p.position < 1000) AS photo_urls,
           (SELECT COALESCE(r.haul_post_slug, ha.post_slug) FROM registry_items r
              LEFT JOIN acquisitions ha ON ha.id = r.acquisition_id
             WHERE r.id = d.registry_item_id) AS haul_slug
    FROM listing_drafts d WHERE d.id = ${draftId}::uuid`);
  if (!d) return null;
  return {
    ...queueItemFromRow(d, templates),
    ebayCategoryId: (d.ebay_category_id as string | null) ?? null,
    status: String(d.status),
    aiMeta: (d.ai_meta ?? {}) as Record<string, unknown>,
  };
}

function queueItemFromRow(d: Row, templates: Record<TemplateKey, string>): NiftyQueueItem {
  {
    const meta = (d.ai_meta ?? {}) as Record<string, unknown>;
    const ident = (meta.identification ?? {}) as Record<string, unknown>;
    const key = pickTemplateKey({
      kind: ident.kind as string | undefined,
      categoryPath: d.ebay_category_name as string | null,
      shippingProfile: d.shipping_profile as string | null,
      title: d.title as string | null,
    });
    return {
      draftId: String(d.id),
      templateKey: key,
      templateId: templates[key],
      title: String(d.title ?? ""),
      description: hashtagFreeDescription(String(d.description ?? "")),
      condition: String(d.condition ?? "Used"),
      conditionNote: (d.condition_note as string | null) ?? null,
      price: Number(d.price),
      venuePrices: (d.venue_prices as Record<string, number> | null) ?? null,
      quantity: Number(d.quantity ?? 1),
      sku: (d.bin_sku as string | null) ?? null,
      lotOf: (((meta.lot ?? {}) as { parts?: unknown[] }).parts ?? []).length || null,
      privateNotes: niftyPrivateNotes(String(d.id), (d.bin_sku as string | null) ?? null, (d.haul_slug as string | null) ?? null),
      photos: ((d.photo_urls as string[] | null) ?? []).slice(0, 24),
      ebayCategoryPath: (d.ebay_category_name as string | null) ?? null,
      itemSpecifics: (d.item_specifics as Record<string, string | string[]> | null) ?? {},
      storeCategoryIds: (d.store_category_ids as string[] | null) ?? [],
      shippingProfile: (d.shipping_profile as string | null) ?? null,
      ...(() => {
        if (d.weight_oz != null && Number(d.weight_oz) > 0) return { weightOz: Number(d.weight_oz), weightSource: "given" as const };
        const w = (meta.weight ?? null) as { oz?: number | null } | null;
        if (w?.oz) return { weightOz: Number(w.oz), weightSource: "assumed" as const };
        // Written before weights were assumed: apply the same rules now.
        const plan = planWeight({
          givenOz: null,
          kind: (ident.kind as string | undefined) ?? null,
          title: (d.title as string | null) ?? null,
          identification: (ident.identification as string | undefined) ?? null,
          sizeInches: (((d.facts ?? {}) as Record<string, unknown>).size_inches as string | undefined) ?? null,
          source: String(d.source ?? ""),
        });
        return plan.oz ? { weightOz: plan.oz, weightSource: "assumed" as const } : { weightOz: null, weightSource: null };
      })(),
    };
  }
}

/** What the extension reports back for one draft. */
export async function recordNiftyResult(
  draftId: string,
  r: { niftyId?: string | null; warnings?: string[]; error?: string | null }
): Promise<{ ok: boolean; error?: string }> {
  const warnings = (r.warnings ?? []).map((w) => String(w).slice(0, 300)).slice(0, 40);
  const niftyId = niftyIdFrom(r.niftyId);
  if (niftyId) {
    const done = await rows(sql`
      UPDATE listing_drafts SET status = 'in_nifty', nifty_item_id = ${niftyId}, nifty_sent_at = now(),
             nifty_error = NULL, nifty_warnings = ${JSON.stringify(warnings)}::jsonb, updated_at = now()
      WHERE id = ${draftId} AND status = 'approved' AND nifty_item_id IS NULL RETURNING registry_item_id`);
    if (!done.length) return { ok: false, error: "Draft isn't approved-and-unsent any more" };
    // Link the registry item to its Nifty record (Phase 1 registry).
    const reg = done[0].registry_item_id;
    if (reg) {
      await db.execute(sql`
        UPDATE registry_items SET nifty_id = COALESCE(nifty_id, ${niftyId}), updated_at = now()
        WHERE id = ${String(reg)}`).catch(() => undefined);
    }
    return { ok: true };
  }
  const msg = String(r.error ?? "No Nifty id came back").slice(0, 1500);
  await db.execute(sql`
    UPDATE listing_drafts SET nifty_error = ${msg}, nifty_warnings = ${JSON.stringify(warnings)}::jsonb, updated_at = now()
    WHERE id = ${draftId}`);
  return { ok: true };
}

/** Pure: may an "in Nifty" draft go back to Approved? Only while Nifty never
 *  showed FIA the item (no capture of that Nifty id). A captured item really
 *  is in Nifty, and sending it again would make a second listing. */
export function backToApprovedBlock(d: { status: string; captured: boolean }): string | null {
  if (d.status !== "in_nifty") return `Only an "in Nifty" draft can go back to approved (this one is "${d.status.replace("_", " ")}")`;
  if (d.captured) return "FIA has seen this item in Nifty, so it is there. Not reset: find it in Nifty instead.";
  return null;
}

/** "Back to approved" (Dec 19 2026): for a send the extension reported as
 *  done that never reached Nifty. Clears the dead Nifty id so the extension
 *  sends the draft again; the old id and send time are kept in
 *  ai_meta.niftyResets. Unlinks the registry row only if it still points at
 *  that same dead id. */
export async function backToApproved(draftId: string, who: string): Promise<{ ok: boolean; error?: string }> {
  const [d] = await rows(sql`
    SELECT d.status, d.nifty_item_id, d.nifty_sent_at, d.registry_item_id,
           EXISTS (SELECT 1 FROM items i WHERE i.nifty_id = d.nifty_item_id) AS captured
    FROM listing_drafts d WHERE d.id = ${draftId}::uuid`);
  if (!d) return { ok: false, error: "Draft not found" };
  const block = backToApprovedBlock({ status: String(d.status), captured: d.captured === true });
  if (block) return { ok: false, error: block };
  const oldId = (d.nifty_item_id as string | null) ?? null;
  const entry = { niftyId: oldId, sentAt: d.nifty_sent_at ?? null, at: new Date().toISOString(), by: who };
  const done = await rows(sql`
    UPDATE listing_drafts
       SET status = 'approved', nifty_item_id = NULL, nifty_sent_at = NULL, nifty_error = NULL,
           nifty_warnings = '[]'::jsonb,
           ai_meta = jsonb_set(COALESCE(ai_meta, '{}'::jsonb), '{niftyResets}',
                     COALESCE(ai_meta->'niftyResets', '[]'::jsonb) || ${JSON.stringify([entry])}::jsonb),
           updated_at = now()
     WHERE id = ${draftId}::uuid AND status = 'in_nifty' RETURNING id`);
  if (!done.length) return { ok: false, error: "The draft changed meanwhile; reload the page" };
  if (oldId && d.registry_item_id) {
    await db
      .execute(sql`
        UPDATE registry_items SET nifty_id = NULL, updated_at = now()
         WHERE id = ${String(d.registry_item_id)} AND nifty_id = ${oldId} AND nifty_item_ref IS NULL`)
      .catch(() => undefined);
  }
  return { ok: true };
}
