// eBay Store newsletters: drafts in FIA, scheduled on eBay on Todd's say-so.
//
// The flow: createDraft → Todd edits → scheduleNewsletter (his approval) →
// the newsletter exists on eBay with a send time at least a day out →
// cancelNewsletter removes it from eBay any time before then.
//
// Nothing in this file runs on a timer. Rules live in newsletter-core.ts.

import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { ebayNewsletters, ebayStoreCategories } from "@/db/schema";
import { getAllPosts, displayLocation } from "@/lib/posts";
import { SellApiError } from "./sell-api";
import {
  createCampaign,
  deleteCampaign,
  getCampaign,
  getPreviewHtml,
  checkAudiences,
  checkCampaigns,
  firstArray,
  ebayErrorText,
  type EmailCampaignType,
} from "./email-campaigns";
import {
  JUST_IN_DAYS,
  DEFAULT_AUDIENCE,
  STUDIO_TYPES,
  WELCOME_COPY,
  campaignPayload,
  composeHaulCopy,
  defaultScheduleAt,
  draftProblems,
  ebayTime,
  tooCloseTo,
  type DraftProblem,
  type NewsletterDraft,
  type StudioType,
} from "./newsletter-core";

export type NewsletterRow = typeof ebayNewsletters.$inferSelect;

const RELIST_GRACE_DAYS = 3; // same rule as getNewArrivals in storefront.ts

// "Just in" is counted in whole days, US Central: anything listed on or
// after the day 30 days ago. Counting to the minute made an item stop being
// Just in while Todd was still editing (Dec 19, 2026: two plates listed
// 30 days and four minutes earlier).
const JUST_IN_CUTOFF = sql`((date_trunc('day', now() AT TIME ZONE 'America/Chicago') - make_interval(days => ${JUST_IN_DAYS})) AT TIME ZONE 'America/Chicago')`;

export type Candidate = {
  itemId: string;
  title: string;
  price: string | null;
  imageUrl: string | null;
  /** When this listing started on eBay. */
  listedAt: string;
  /** First listed in the last 30 days and not a recreate of older stock. */
  justIn: boolean;
};

/**
 * In-stock eBay listings tied to a journal haul, Just-in first then by price.
 * "Just in" = started in the last 30 days AND the registry has no older row
 * with the same title under a different eBay number (a Nifty recreate).
 */
export async function haulCandidates(slug: string, limit = 80 /* the editor asks for every one */): Promise<Candidate[]> {
  const res = await db.execute(sql`
    SELECT l.item_id AS "itemId", l.title, l.price::text AS price, l.primary_image_url AS "imageUrl",
           l.start_time AS "listedAt",
           (l.start_time > ${JUST_IN_CUTOFF}
             AND NOT EXISTS (
               SELECT 1 FROM registry_items x
               WHERE x.title_normalized = r.title_normalized
                 AND x.primary_ebay_item_id IS NOT NULL
                 AND x.primary_ebay_item_id <> l.item_id
                 AND x.created_at < l.start_time - make_interval(days => ${RELIST_GRACE_DAYS})
             )) AS "justIn"
    FROM registry_items r
    JOIN ebay_listings l ON l.item_id = r.primary_ebay_item_id
    WHERE r.haul_post_slug = ${slug} AND l.quantity > 0 AND l.start_time IS NOT NULL
    ORDER BY "justIn" DESC, l.price DESC NULLS LAST
    LIMIT ${Math.max(1, Math.min(1500, limit))}
  `);
  return (res.rows as Record<string, unknown>[]).map((r) => ({
    itemId: String(r.itemId),
    title: String(r.title ?? "").replace(/&amp;/g, "&").replace(/&apos;/g, "'").replace(/&quot;/g, '"'),
    price: r.price == null ? null : String(r.price),
    imageUrl: r.imageUrl == null ? null : String(r.imageUrl),
    listedAt: new Date(r.listedAt as string).toISOString(),
    justIn: r.justIn === true,
  }));
}

export type HaulOption = { slug: string; title: string; date: string; location: string | null; excerpt: string; justInCount: number };

/** Journal hauls with Just-in stock on eBay, most Just-in items first. */
export async function haulOptions(): Promise<HaulOption[]> {
  const res = await db.execute(sql`
    SELECT r.haul_post_slug AS slug, count(*)::int AS n
    FROM registry_items r
    JOIN ebay_listings l ON l.item_id = r.primary_ebay_item_id
    WHERE r.haul_post_slug IS NOT NULL AND l.quantity > 0
      AND l.start_time > ${JUST_IN_CUTOFF}
      AND NOT EXISTS (
        SELECT 1 FROM registry_items x
        WHERE x.title_normalized = r.title_normalized
          AND x.primary_ebay_item_id IS NOT NULL
          AND x.primary_ebay_item_id <> l.item_id
          AND x.created_at < l.start_time - make_interval(days => ${RELIST_GRACE_DAYS})
      )
    GROUP BY 1 ORDER BY n DESC
  `);
  const counts = new Map((res.rows as { slug: string; n: number }[]).map((r) => [r.slug, Number(r.n)]));
  // Only published journal posts: the story must already be Todd's own words.
  return getAllPosts()
    .filter((p) => p.type === "haul" && counts.has(p.slug))
    .map((p) => ({
      slug: p.slug,
      title: p.title,
      date: p.date,
      location: displayLocation(p),
      excerpt: p.excerpt ?? "",
      justInCount: counts.get(p.slug) ?? 0,
    }))
    .sort((a, b) => b.justInCount - a.justInCount);
}

/** Top-level store categories with stock, for the Welcome's automatic picks. */
export async function welcomeCategories(): Promise<{ id: string; name: string }[]> {
  const rows = await db
    .select({ id: ebayStoreCategories.categoryId, name: ebayStoreCategories.name, parent: ebayStoreCategories.parentCategoryId })
    .from(ebayStoreCategories);
  return rows
    .filter((r) => !r.parent || r.parent === "0" || r.parent === "-999")
    .map((r) => ({ id: r.id, name: r.name.replace(/&amp;/g, "&").replace(/&apos;/g, "'") }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Audiences eBay offers for a type; falls back to the usual ones if eBay can't be asked. */
export async function audienceOptions(type: EmailCampaignType): Promise<{ code: string; name: string }[]> {
  const r = await checkAudiences(type);
  const list = firstArray(r.body, ["audiences"])
    .map((a) => ({ code: String(a.code ?? ""), name: String(a.name ?? a.audienceType ?? a.code ?? "") }))
    .filter((a) => a.code);
  if (list.length) return list;
  return (DEFAULT_AUDIENCE[type as StudioType] ?? []).map((code) => ({ code, name: code }));
}

export async function listNewsletters(): Promise<NewsletterRow[]> {
  return db.select().from(ebayNewsletters).orderBy(desc(ebayNewsletters.createdAt)).limit(100);
}

export async function getNewsletter(id: string): Promise<NewsletterRow | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [row] = await db.select().from(ebayNewsletters).where(eq(ebayNewsletters.id, id)).limit(1);
  return row ?? null;
}

/** A new draft, filled in as far as the facts allow. Nothing goes to eBay. */
export async function createDraft(type: string, haulSlug?: string | null): Promise<NewsletterRow> {
  if (!(STUDIO_TYPES as readonly string[]).includes(type)) throw new Error("That newsletter type cannot be built here yet.");
  const t = type as StudioType;
  let subject = "";
  let message = "";
  let itemIds: string[] = [];
  let slug: string | null = null;

  if (t === "WELCOME") {
    ({ subject, message } = WELCOME_COPY);
  } else {
    const hauls = await haulOptions();
    const haul = haulSlug ? hauls.find((h) => h.slug === haulSlug) : hauls[0];
    if (!haul) throw new Error(haulSlug ? "That haul has no Just-in items on eBay." : "No journal haul has Just-in items on eBay right now.");
    slug = haul.slug;
    ({ subject, message } = composeHaulCopy(haul));
    const cands = await haulCandidates(haul.slug);
    itemIds = cands.filter((c) => c.justIn).slice(0, 10).map((c) => c.itemId);
  }

  const [row] = await db
    .insert(ebayNewsletters)
    .values({
      type: t,
      subject,
      message,
      audienceCodes: DEFAULT_AUDIENCE[t],
      itemIds,
      haulSlug: slug,
      scheduleAt: defaultScheduleAt(),
    })
    .returning();
  return row;
}

export type DraftEdit = {
  subject?: string;
  message?: string;
  audienceCodes?: string[];
  itemIds?: string[];
  categoryId?: string | null;
  scheduleAt?: string | null;
};

/** Save Todd's edits. Only a draft (or a failed one) can be edited. */
export async function saveDraft(id: string, edit: DraftEdit): Promise<NewsletterRow> {
  const row = await getNewsletter(id);
  if (!row) throw new Error("Newsletter not found.");
  if (row.status !== "draft" && row.status !== "failed") throw new Error("Only a draft can be edited. Cancel the scheduled one first.");
  const set: Partial<typeof ebayNewsletters.$inferInsert> = { updatedAt: new Date(), status: "draft" };
  if (typeof edit.subject === "string") set.subject = edit.subject;
  if (typeof edit.message === "string") set.message = edit.message;
  if (Array.isArray(edit.audienceCodes)) set.audienceCodes = edit.audienceCodes.map(String);
  if (Array.isArray(edit.itemIds)) set.itemIds = edit.itemIds.map(String);
  if (edit.categoryId !== undefined) set.categoryId = edit.categoryId || null;
  if (edit.scheduleAt !== undefined) {
    const d = edit.scheduleAt ? new Date(edit.scheduleAt) : null;
    set.scheduleAt = d && !isNaN(d.getTime()) ? d : null;
  }
  const [saved] = await db.update(ebayNewsletters).set(set).where(eq(ebayNewsletters.id, id)).returning();
  return saved;
}

function asDraft(row: NewsletterRow): NewsletterDraft {
  return {
    type: row.type as EmailCampaignType,
    subject: row.subject,
    message: row.message,
    audienceCodes: row.audienceCodes,
    itemIds: row.itemIds,
    categoryId: row.categoryId,
    scheduleAt: row.scheduleAt,
  };
}

/**
 * Everything that stands between a draft and eBay: the wording rules, items
 * that sold or are not Just in, and the 14-day spacing.
 */
export async function problemsFor(row: NewsletterRow): Promise<DraftProblem[]> {
  let older = 0;
  let olderTitles: string[] = [];
  const extra: DraftProblem[] = [];
  if (row.itemIds.length) {
    const res = await db.execute(sql`
      SELECT l.item_id AS id, l.title AS title, (l.quantity > 0) AS live,
        (l.start_time > ${JUST_IN_CUTOFF}
          AND NOT EXISTS (
            SELECT 1 FROM registry_items r JOIN registry_items x ON x.title_normalized = r.title_normalized
            WHERE r.primary_ebay_item_id = l.item_id
              AND x.primary_ebay_item_id IS NOT NULL AND x.primary_ebay_item_id <> l.item_id
              AND x.created_at < l.start_time - make_interval(days => ${RELIST_GRACE_DAYS})
          )) AS "justIn"
      FROM ebay_listings l WHERE l.item_id IN ${sql`(${sql.join(row.itemIds.map((i) => sql`${i}`), sql`, `)})`}
    `);
    const seen = new Map((res.rows as { id: string; title: string; live: boolean; justIn: boolean }[]).map((r) => [String(r.id), r]));
    const gone = row.itemIds.filter((id) => !seen.get(id)?.live);
    if (gone.length)
      extra.push({ field: "items", text: `${gone.length} chosen item(s) are no longer for sale on eBay (${gone.slice(0, 3).join(", ")}${gone.length > 3 ? ", …" : ""}). Remove them.` });
    const olderIds = row.itemIds.filter((id) => seen.get(id)?.live && !seen.get(id)?.justIn);
    older = olderIds.length;
    olderTitles = olderIds.map((id) => String(seen.get(id)?.title ?? id).replace(/&amp;/g, "&").replace(/&apos;/g, "'"));
  }
  const problems = [...draftProblems(asDraft(row), { olderItemCount: older, olderTitles }), ...extra];
  if (row.scheduleAt) {
    const others = await db
      .select({ id: ebayNewsletters.id, type: ebayNewsletters.type, status: ebayNewsletters.status, scheduleAt: ebayNewsletters.scheduleAt, subject: ebayNewsletters.subject })
      .from(ebayNewsletters)
      .where(and(inArray(ebayNewsletters.status, ["scheduled"]), sql`${ebayNewsletters.id} <> ${row.id}`));
    const clash = row.type === "WELCOME" ? null : tooCloseTo(row.scheduleAt, others);
    if (clash)
      problems.push({
        field: "schedule",
        text: `"${clash.subject}" is scheduled within 14 days of this one. eBay sends a buyer one newsletter every 14 days, so one of them would not arrive.`,
      });
  }
  return problems;
}

function failureText(e: unknown): string {
  if (e instanceof SellApiError) {
    let body: unknown = e.body;
    try {
      body = JSON.parse(e.body);
    } catch {
      /* keep the text */
    }
    const said = ebayErrorText(body);
    return `eBay said HTTP ${e.status}${said ? ` — ${said}` : e.body ? ` — ${e.body.slice(0, 300)}` : ""}`;
  }
  return e instanceof Error ? e.message : String(e);
}

/**
 * Todd's approval: create the newsletter on eBay with its send time.
 * Checked again here, at the last moment. Never retried automatically: if
 * eBay's answer is unclear the row says so and the campaign list is checked
 * for it, so a second copy is not created.
 */
export async function scheduleNewsletter(id: string): Promise<{ row: NewsletterRow; problems: DraftProblem[] }> {
  const row = await getNewsletter(id);
  if (!row) throw new Error("Newsletter not found.");
  if (row.status === "scheduled") throw new Error("This newsletter is already scheduled on eBay.");
  if (row.ebayCampaignId) throw new Error("This newsletter already has an eBay campaign. Cancel it before scheduling again.");
  const problems = await problemsFor(row);
  if (problems.length) return { row, problems };

  const draft = asDraft(row);
  const payload = campaignPayload(draft);
  let campaignId: string | null = null;
  let ebayStatus: string | null = null;
  try {
    const made = await createCampaign(payload);
    campaignId = made.emailCampaignId ? String(made.emailCampaignId) : null;
    ebayStatus = made.emailCampaignStatus ? String(made.emailCampaignStatus) : null;
    if (!campaignId) {
      // Accepted with no id in the reply: find it by subject and send time.
      const listed = await checkCampaigns(draft.type);
      const match = firstArray(listed.body, ["campaigns", "emailCampaigns"]).filter(
        (c) => c.subject === payload.subject && c.scheduleDate === payload.scheduleDate
      );
      if (match.length === 1 && match[0].emailCampaignId) {
        campaignId = String(match[0].emailCampaignId);
        ebayStatus = match[0].emailCampaignStatus ? String(match[0].emailCampaignStatus) : null;
      }
    }
  } catch (e) {
    const [failed] = await db
      .update(ebayNewsletters)
      .set({ status: "failed", lastError: failureText(e), updatedAt: new Date() })
      .where(eq(ebayNewsletters.id, id))
      .returning();
    return { row: failed, problems: [{ field: "schedule", text: failed.lastError ?? "eBay refused it." }] };
  }

  const [saved] = await db
    .update(ebayNewsletters)
    .set({
      status: "scheduled",
      ebayCampaignId: campaignId,
      ebayStatus,
      approvedAt: new Date(),
      lastError: campaignId
        ? null
        : "eBay accepted the newsletter but did not say which campaign it is. Look in Seller Hub → Store → Store newsletter before doing anything else here.",
      updatedAt: new Date(),
    })
    .where(eq(ebayNewsletters.id, id))
    .returning();
  return { row: saved, problems: [] };
}

/** Take a scheduled newsletter off eBay and return it to a draft. */
export async function cancelNewsletter(id: string): Promise<NewsletterRow> {
  const row = await getNewsletter(id);
  if (!row) throw new Error("Newsletter not found.");
  if (row.status !== "scheduled") throw new Error("Only a scheduled newsletter can be cancelled.");
  if (!row.ebayCampaignId) throw new Error("This newsletter's eBay campaign is not known here. Cancel it in Seller Hub → Store → Store newsletter.");
  try {
    await deleteCampaign(row.ebayCampaignId);
  } catch (e) {
    const [kept] = await db
      .update(ebayNewsletters)
      .set({ lastError: `Could not cancel on eBay: ${failureText(e)}. It is still scheduled there.`, updatedAt: new Date() })
      .where(eq(ebayNewsletters.id, id))
      .returning();
    return kept;
  }
  const [saved] = await db
    .update(ebayNewsletters)
    .set({ status: "draft", ebayCampaignId: null, ebayStatus: null, cancelledAt: new Date(), lastError: null, updatedAt: new Date() })
    .where(eq(ebayNewsletters.id, id))
    .returning();
  return saved;
}

/** What eBay says about a scheduled newsletter now, plus the email it will send. */
export async function remoteView(row: NewsletterRow): Promise<{ status: string | null; scheduleDate: string | null; html: string | null; error: string | null }> {
  if (!row.ebayCampaignId) return { status: null, scheduleDate: null, html: null, error: null };
  try {
    const c = await getCampaign(row.ebayCampaignId);
    let html: string | null = null;
    try {
      html = await getPreviewHtml(row.ebayCampaignId);
    } catch {
      /* the preview is a nicety */
    }
    const status = c.emailCampaignStatus ? String(c.emailCampaignStatus) : null;
    if (status && status !== row.ebayStatus)
      await db.update(ebayNewsletters).set({ ebayStatus: status }).where(eq(ebayNewsletters.id, row.id));
    return { status, scheduleDate: c.scheduleDate ? String(c.scheduleDate) : null, html, error: null };
  } catch (e) {
    return { status: null, scheduleDate: null, html: null, error: failureText(e) };
  }
}

export { ebayTime };
