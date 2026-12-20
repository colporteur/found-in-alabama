// eBay Store newsletter tools for the FIA connector. Offered only on
// connections Todd has allowed to write. They let an assistant see what a
// newsletter could be built from and save a DRAFT for Todd.
//
// Nothing here can put a newsletter on eBay, schedule one, cancel one or
// change who it goes to. Those are buttons on /admin/ebay/newsletters that
// only Todd, signed in, can press.

import { getPost } from "@/lib/posts";
import {
  createDraft,
  getNewsletter,
  haulCandidates,
  haulOptions,
  listNewsletters,
  problemsFor,
  saveDraft,
  type NewsletterRow,
} from "@/lib/ebay/newsletters";
import { ITEM_LIMITS, JUST_IN_DAYS, MIN_DAYS_BETWEEN, type StudioType } from "@/lib/ebay/newsletter-core";
import { NEWSLETTER_GUIDANCE } from "@/lib/ebay/newsletter-guidance";
import { EMAIL_CAMPAIGN_LABELS, type EmailCampaignType } from "@/lib/ebay/email-campaigns-core";
import { argEnum, argStr, type ToolDef } from "./protocol";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ADMIN = "https://www.foundinalabama.com/admin/ebay/newsletters";

const central = (d: Date | null) =>
  d ? `${d.toLocaleString("en-US", { timeZone: "America/Chicago", dateStyle: "medium", timeStyle: "short" })} Central` : null;

function newsletterId(a: Record<string, unknown>): string {
  const id = argStr(a, "newsletter_id", 40) ?? "";
  if (!UUID.test(id)) throw new Error("newsletter_id must be an id from newsletter_overview.");
  return id;
}

function summary(r: NewsletterRow) {
  return {
    newsletter_id: r.id,
    type: EMAIL_CAMPAIGN_LABELS[r.type as EmailCampaignType] ?? r.type,
    status: r.status === "scheduled" ? "scheduled on eBay by Todd" : r.status,
    subject: r.subject,
    sendTime: central(r.scheduleAt),
    haul: r.haulSlug,
    items: r.itemIds.length,
    adminUrl: `${ADMIN}/${r.id}`,
  };
}

/** Journal post text without markup, for writing from. Todd's own words. */
function plain(html: string): string {
  return html
    .replace(/<\/(p|h\d|li|div)>/gi, "\n\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, 6000);
}

/** The earliest day another newsletter to subscribers could go out. */
function nextOpenDay(rows: NewsletterRow[]): string | null {
  const last = rows
    .filter((r) => r.status === "scheduled" && r.type !== "WELCOME" && r.scheduleAt)
    .map((r) => r.scheduleAt!.getTime())
    .sort((a, b) => b - a)[0];
  if (!last) return null;
  return central(new Date(last + MIN_DAYS_BETWEEN * 86_400_000));
}

export function newsletterTools(_who: string): ToolDef[] {
  return [
    {
      name: "newsletter_overview",
      title: "eBay newsletters: where things stand",
      description:
        "Todd's eBay Store newsletters: every draft and scheduled one, the journal hauls that have Just-in listings to build an issue from, when the next one could go out, and how he wants them written. Start here before drafting.",
      inputSchema: { type: "object", properties: {} },
      run: async () => {
        const [rows, hauls] = await Promise.all([listNewsletters(), haulOptions()]);
        return {
          newsletters: rows.slice(0, 30).map(summary),
          nextOpenSendDay: nextOpenDay(rows) ?? "any day (nothing is scheduled)",
          haulsWithJustInItems: hauls.slice(0, 15).map((h) => ({
            haul: h.slug,
            title: h.title,
            posted: h.date,
            location: h.location,
            justInItems: h.justInCount,
          })),
          justInMeans: `first listed on eBay in the last ${JUST_IN_DAYS} days and not a recreate of older stock`,
          guidance: NEWSLETTER_GUIDANCE,
          adminUrl: ADMIN,
        };
      },
    },
    {
      name: "newsletter_haul",
      title: "A haul to write an issue from",
      description:
        "One journal haul for a newsletter: Todd's own post (title, date, place, text) and its in-stock eBay listings with price, each marked Just in or older stock. Use the post and these titles as the only facts. Give a haul from newsletter_overview.",
      inputSchema: {
        type: "object",
        properties: {
          haul: { type: "string", description: "Haul slug from newsletter_overview" },
          find: { type: "string", description: "Optional words that must all be in a listing's title, to look through a large haul (e.g. 'railroad photo')" },
        },
        required: ["haul"],
      },
      run: async (a) => {
        const slug = argStr(a, "haul", 120) ?? "";
        const post = getPost(slug);
        if (!post || post.type !== "haul") throw new Error("No published journal haul has that slug.");
        const all = await haulCandidates(slug, 1500);
        const words = (argStr(a, "find", 80) ?? "").toLowerCase().split(/\s+/).filter(Boolean);
        const matching = words.length ? all.filter((i) => words.every((w) => i.title.toLowerCase().includes(w))) : all;
        const items = matching.slice(0, 150);
        return {
          haul: slug,
          title: post.title,
          posted: post.date,
          excerpt: post.excerpt ?? "",
          post: plain(post.contentHtml),
          listingsInStock: all.length,
          justInCount: all.filter((i) => i.justIn).length,
          matching: matching.length,
          items: items.map((i) => ({
            item_id: i.itemId,
            title: i.title,
            price: i.price ? `$${i.price}` : null,
            listed: i.listedAt.slice(0, 10),
            justIn: i.justIn,
          })),
          note:
            matching.length > items.length
              ? `Showing ${items.length} of ${matching.length}, Just in first, then highest price. Use "find" with title words to see the rest.`
              : "Just in first, then highest price.",
        };
      },
    },
    {
      name: "newsletter_get",
      title: "One newsletter draft",
      description:
        "A newsletter as it stands: subject, message, chosen items, send time, status, and anything that would stop Todd from scheduling it. Read it before changing a draft.",
      inputSchema: {
        type: "object",
        properties: { newsletter_id: { type: "string" } },
        required: ["newsletter_id"],
      },
      run: async (a) => {
        const row = await getNewsletter(newsletterId(a));
        if (!row) throw new Error("No newsletter has that id.");
        const cands = row.haulSlug ? await haulCandidates(row.haulSlug, 1500) : [];
        const byId = new Map(cands.map((c) => [c.itemId, c]));
        return {
          ...summary(row),
          message: row.message,
          goesTo: row.audienceCodes,
          chosenItems: row.itemIds.map((id) => ({ item_id: id, title: byId.get(id)?.title ?? null, price: byId.get(id)?.price ?? null, justIn: byId.get(id)?.justIn ?? null })),
          editableFromHere: row.status === "draft" || row.status === "failed",
          problems: row.status === "scheduled" ? [] : (await problemsFor(row)).map((p) => p.text),
          ebayRefusal: row.lastError,
          limits: { subject: 70, message: 1000, items: ITEM_LIMITS[row.type as StudioType] ?? null },
        };
      },
    },
    {
      name: "newsletter_create_draft",
      title: "Start a newsletter draft",
      description:
        "Start a draft haul issue for Todd from one journal haul. It is filled with a plain first version and the haul's ten highest-priced Just-in items; improve it with newsletter_save_draft. This only makes a draft in the FIA admin. It does not put anything on eBay; only Todd can schedule a newsletter. Use it when Todd asks for a newsletter draft.",
      readOnly: false,
      inputSchema: {
        type: "object",
        properties: {
          type: { type: "string", enum: ["haul_issue"], default: "haul_issue" },
          haul: { type: "string", description: "Haul slug from newsletter_overview" },
        },
        required: ["haul"],
      },
      run: async (a) => {
        argEnum(a, "type", ["haul_issue"] as const, "haul_issue");
        const slug = argStr(a, "haul", 120);
        if (!slug) throw new Error("Say which haul.");
        const row = await createDraft("ITEM_SHOWCASE", slug);
        return { ...summary(row), message: row.message, next: "Read newsletter_haul, then save better wording and item choices with newsletter_save_draft." };
      },
    },
    {
      name: "newsletter_save_draft",
      title: "Save wording and items to a draft",
      description:
        "Save a subject, a message and/or the chosen items to a newsletter that is still a draft. Returns anything that would stop Todd from scheduling it, so fix those and save again. Follow the guidance from newsletter_overview. This cannot schedule, send or cancel anything, change who it goes to or change the send time; Todd does those in the FIA admin. When the draft is clean, give Todd its adminUrl and say it is ready for him to look at.",
      readOnly: false,
      inputSchema: {
        type: "object",
        properties: {
          newsletter_id: { type: "string" },
          subject: { type: "string", description: "70 characters at most" },
          message: { type: "string", description: "Plain text, 1,000 characters at most" },
          item_ids: { type: "array", items: { type: "string" }, description: "eBay item numbers from newsletter_haul, in the order to show (4 to 10)" },
        },
        required: ["newsletter_id"],
      },
      run: async (a) => {
        const id = newsletterId(a);
        const before = await getNewsletter(id);
        if (!before) throw new Error("No newsletter has that id.");
        let itemIds: string[] | undefined;
        if (Array.isArray(a.item_ids)) {
          itemIds = a.item_ids.map((x) => String(x).trim());
          // Only listings from this newsletter's own haul may be chosen.
          const allowed = new Set((before.haulSlug ? await haulCandidates(before.haulSlug, 1500) : []).map((c) => c.itemId));
          const strangers = itemIds.filter((x) => !allowed.has(x));
          if (strangers.length) throw new Error(`These are not in-stock listings from this haul: ${strangers.slice(0, 5).join(", ")}.`);
        }
        const subject = typeof a.subject === "string" ? a.subject.slice(0, 200) : undefined;
        const message = typeof a.message === "string" ? a.message.slice(0, 3000) : undefined;
        if (subject === undefined && message === undefined && itemIds === undefined) throw new Error("Nothing to save.");
        const row = await saveDraft(id, { subject, message, itemIds });
        const problems = (await problemsFor(row)).map((p) => p.text);
        return {
          ...summary(row),
          saved: true,
          problems,
          next: problems.length
            ? "Fix the problems and save again."
            : "The draft is clean. Give Todd the adminUrl; he checks it and schedules it himself.",
        };
      },
    },
  ];
}
