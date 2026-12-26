// "We buy" submissions (WE-BUY-1): stored in buy_offers, photos in R2, and
// each finished one opened as an inbox case (venue fia/tes, kind buy_offer)
// with an email to Todd and a confirmation to the seller.
//
// Raw SQL against its own table, so nothing else changes shape and every
// reader is quiet until migration 0067 has run.
//
// The browser sends a submission in three steps (start → photos → finish)
// because Vercel refuses request bodies over 4.5 MB. A submission whose
// browser never reaches "finish" is finished by the inbox sync instead, so a
// seller who closes the tab early is not lost.

import { randomUUID, createHash } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import sharp from "sharp";
import { db } from "@/db";
import { appSettings, commsCases, commsMessages } from "@/db/schema";
import { putObject, publicUrl, r2Config } from "@/lib/storage/r2";
import { previewOf } from "@/lib/comms/ebay-core";
import { recomputeCase } from "@/lib/comms/sync";
import { replyLink } from "@/lib/comms/site-mail-core";
import { BUY_ADDRESS, BUY_BRAND, MAX_PHOTOS, SHIP_SERVICES, alertMail, buyThreadKey, caseTitle, cleanBuySettings, confirmMail, isBuySite, isPossibleSpam, replyProblem, shipEstimate, summaryText, type BuySettings, type BuyShipService, type BuySite, type BuySubmission, type ShipRates, type Handover, type PayPref } from "./core";
import { sendMail } from "./mail";
import { getFiaShipSettings } from "@/lib/fia/settings";

type R = Record<string, unknown>;
const rows = async (q: ReturnType<typeof sql>) => ((await db.execute(q)) as unknown as { rows?: R[] }).rows ?? [];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const str = (v: unknown) => (v == null || v === "" ? null : String(v));
const iso = (v: unknown): string | null => (v == null ? null : v instanceof Date ? v.toISOString() : `${String(v).replace(" ", "T")}Z`);

const SETTINGS_KEY = "buying";
/** Most submissions one address may start in an hour, and everyone together in a day. */
const PER_IP_HOUR = 4;
const ALL_PER_DAY = 60;
/** Most "possible spam" ones kept in a day. Counted apart, so a flood of them can't close the form to people. */
const SPAM_PER_DAY = 15;
/** A started submission the browser never finished is finished for it after this long. */
const STALE_MINUTES = 20;

let readyCache: boolean | null = null;
/** Has migration 0067 run? */
export async function buyingReady(): Promise<boolean> {
  if (readyCache) return true;
  try {
    await db.execute(sql`SELECT 1 FROM buy_offers LIMIT 1`);
    readyCache = true;
  } catch {
    return false;
  }
  return true;
}

export async function getBuySettings(): Promise<BuySettings> {
  try {
    const [row] = await db.select().from(appSettings).where(eq(appSettings.key, SETTINGS_KEY)).limit(1);
    return cleanBuySettings(row?.value);
  } catch {
    return cleanBuySettings(null);
  }
}

export async function saveBuySettings(raw: unknown): Promise<BuySettings> {
  const value = cleanBuySettings(raw, await getBuySettings());
  await db.insert(appSettings).values({ key: SETTINGS_KEY, value, updatedAt: new Date() }).onConflictDoUpdate({ target: appSettings.key, set: { value, updatedAt: new Date() } });
  return value;
}

/** Is the form open on this site? Closed when the switch is off or the table isn't there yet. */
export async function buyingOpen(site: BuySite): Promise<boolean> {
  if (!(await buyingReady())) return false;
  return (await getBuySettings())[site].on;
}

/** Signs upload tokens and blurs IP addresses. NextAuth already needs it set. */
export const buySecret = (): string | null => process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET || null;

export function ipHash(ip: string | null | undefined): string | null {
  const v = String(ip ?? "").split(",")[0].trim();
  if (!v) return null;
  return createHash("sha256").update(`${buySecret() ?? ""}|${v}`).digest("hex").slice(0, 32);
}

/** The rate tables the estimate reads: the shop's own, editable at /admin/fia-shop. */
export async function buyShipRates(): Promise<ShipRates> {
  const s = await getFiaShipSettings();
  return { ground: s.groundTable, media: s.mediaTable };
}

export type StartResult = { ok: true; id: string } | { ok: false; status: number; error: string };

export async function startOffer(s: BuySubmission, ip: string | null): Promise<StartResult> {
  if (!(await buyingOpen(s.site))) return { ok: false, status: 409, error: "I'm not buying at the moment. Please check back soon." };
  const [count] = await rows(sql`
    SELECT count(*) FILTER (WHERE ip_hash = ${ip} AND created_at > now() - interval '1 hour')::int AS mine,
           count(*) FILTER (WHERE created_at > now() - interval '1 day' AND description NOT LIKE '%[Site note: possible spam.%')::int AS everyone,
           count(*) FILTER (WHERE created_at > now() - interval '1 day' AND description LIKE '%[Site note: possible spam.%')::int AS spam
    FROM buy_offers`);
  const full = isPossibleSpam(s) ? Number(count?.spam ?? 0) >= SPAM_PER_DAY : Number(count?.everyone ?? 0) >= ALL_PER_DAY;
  if ((ip && Number(count?.mine ?? 0) >= PER_IP_HOUR) || full) {
    return { ok: false, status: 429, error: `The form has had a lot of submissions just now. Please try again in a little while, or email ${BUY_ADDRESS[s.site]}.` };
  }
  const [row] = await rows(sql`
    INSERT INTO buy_offers (site, seller_name, seller_email, seller_city, seller_state, seller_zip, description, asking_price, wants_offer, shipping_included, est_weight_lb, handover, pay_pref, owns_confirmed_at, ip_hash)
    VALUES (${s.site}, ${s.name}, ${s.email}, ${s.city}, ${s.state}, ${s.zip}, ${s.description}, ${s.askingPrice}, ${s.wantsOffer}, ${s.shippingIncluded}, ${s.estWeightLb}, ${s.handover}, ${s.payPref}, now(), ${ip})
    RETURNING id`);
  if (!row) return { ok: false, status: 500, error: "That didn't save. Please try again." };
  // The shipping estimate (WE-BUY-3) is worked out here, never taken from the
  // browser. Skipped quietly until migration 0069 has run.
  if (s.shipService) {
    try {
      const est = shipEstimate(s.estWeightLb, s.shipService, await buyShipRates());
      await db.execute(sql`UPDATE buy_offers SET ship_service = ${s.shipService}, ship_estimate = ${est} WHERE id = ${String(row.id)}::uuid`);
    } catch {
      // columns not there yet
    }
  }
  return { ok: true, id: String(row.id) };
}

export type PhotoResult = { ok: true; count: number } | { ok: false; status: number; error: string };

/**
 * Store one photo of a submission that hasn't been finished. The image is
 * re-encoded as a JPEG, which proves it is an image, turns it upright and
 * drops the camera's data (location included).
 */
export async function addPhoto(id: string, bytes: Uint8Array): Promise<PhotoResult> {
  if (!UUID.test(id)) return { ok: false, status: 404, error: "Submission not found." };
  const cfg = r2Config();
  if (!cfg) return { ok: false, status: 503, error: "Photo storage isn't set up." };
  const [o] = await rows(sql`SELECT status, jsonb_array_length(photos) AS n FROM buy_offers WHERE id = ${id}::uuid`);
  if (!o) return { ok: false, status: 404, error: "Submission not found." };
  if (o.status !== "pending") return { ok: false, status: 409, error: "That submission has already been sent." };
  if (Number(o.n) >= MAX_PHOTOS) return { ok: false, status: 409, error: `That's the most photos one submission can carry (${MAX_PHOTOS}).` };
  let jpeg: Buffer;
  let width = 0;
  let height = 0;
  try {
    const out = await sharp(Buffer.from(bytes), { failOn: "none", limitInputPixels: 60_000_000 })
      .rotate()
      .resize({ width: 2000, height: 2000, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 84 })
      .toBuffer({ resolveWithObject: true });
    jpeg = out.data;
    width = out.info.width;
    height = out.info.height;
  } catch {
    return { ok: false, status: 400, error: "That file isn't a photo I can read. JPEG and PNG work best." };
  }
  const key = `buy/${id}/${randomUUID().slice(0, 12)}.jpg`;
  await putObject(cfg, key, new Uint8Array(jpeg), "image/jpeg");
  const photo = JSON.stringify([{ url: publicUrl(cfg, key), key, w: width, h: height }]);
  // The count is checked again in the same statement, so two uploads at once can't pass the limit.
  const [u] = await rows(sql`
    UPDATE buy_offers SET photos = photos || ${photo}::jsonb, updated_at = now()
    WHERE id = ${id}::uuid AND status = 'pending' AND jsonb_array_length(photos) < ${MAX_PHOTOS}
    RETURNING jsonb_array_length(photos) AS n`);
  if (!u) return { ok: false, status: 409, error: "That photo arrived too late to be added." };
  return { ok: true, count: Number(u.n) };
}

export type BuyOffer = BuySubmission & {
  id: string;
  status: string;
  photos: { url: string; w?: number; h?: number }[];
  caseId: string | null;
  createdAt: string | null;
  submittedAt: string | null;
};

function toOffer(r: R): BuyOffer {
  const photos = Array.isArray(r.photos) ? (r.photos as { url?: unknown; w?: number; h?: number }[]).filter((p) => typeof p?.url === "string" && /^https:\/\//.test(p.url as string)).map((p) => ({ url: String(p.url), w: p.w, h: p.h })) : [];
  return {
    id: String(r.id),
    site: isBuySite(r.site) ? r.site : "fia",
    status: String(r.status),
    name: String(r.seller_name ?? ""),
    email: String(r.seller_email ?? ""),
    city: str(r.seller_city),
    state: str(r.seller_state),
    zip: str(r.seller_zip),
    description: String(r.description ?? ""),
    askingPrice: r.asking_price == null ? null : Number(r.asking_price).toFixed(2),
    wantsOffer: !!r.wants_offer,
    shippingIncluded: r.shipping_included == null ? null : !!r.shipping_included,
    estWeightLb: r.est_weight_lb == null ? null : Number(r.est_weight_lb).toFixed(1),
    shipService: (SHIP_SERVICES as readonly string[]).includes(String(r.ship_service)) ? (r.ship_service as BuyShipService) : null,
    shipEstimate: r.ship_estimate == null ? null : Number(r.ship_estimate).toFixed(2),
    handover: (str(r.handover) as Handover | null) ?? null,
    payPref: (str(r.pay_pref) as PayPref | null) ?? null,
    photos,
    caseId: str(r.case_id),
    createdAt: iso(r.created_at),
    submittedAt: iso(r.submitted_at),
  };
}

const siteOrigin = () => (process.env.AUTH_URL ?? process.env.NEXTAUTH_URL ?? "https://www.foundinalabama.com").replace(/\/+$/, "").replace(/\/api\/auth$/, "");

/**
 * Turn a started submission into an inbox case and send the two emails.
 * Claimed first, so pressing send twice (or the sync arriving at the same
 * moment) opens one case and sends one alert.
 */
export async function finishOffer(id: string): Promise<{ ok: true; caseId: string | null } | { ok: false; status: number; error: string }> {
  if (!UUID.test(id)) return { ok: false, status: 404, error: "Submission not found." };
  const [claimed] = await rows(sql`UPDATE buy_offers SET status = 'new', submitted_at = now(), updated_at = now() WHERE id = ${id}::uuid AND status = 'pending' RETURNING *`);
  if (!claimed) {
    const [existing] = await rows(sql`SELECT case_id FROM buy_offers WHERE id = ${id}::uuid`);
    return existing ? { ok: true, caseId: str(existing.case_id) } : { ok: false, status: 404, error: "Submission not found." };
  }
  const o = toOffer(claimed);
  const now = new Date();
  const body = summaryText(o, o.photos.length);
  const [made] = await db
    .insert(commsCases)
    .values({ venue: o.site, kind: "buy_offer", venueThreadId: buyThreadKey(o.id), buyerUsername: o.email, title: caseTitle(o), refType: "buy_offer", refId: o.id, openUrl: replyLink(o.email, `Your ${BUY_BRAND[o.site].name} submission`), createdAt: now })
    .onConflictDoNothing()
    .returning({ id: commsCases.id });
  const caseId = made?.id ?? null;
  if (caseId) {
    await db
      .insert(commsMessages)
      .values({ caseId, source: "portal", direction: "in", venueMessageId: `buy:${o.id}`, sender: o.name, subject: caseTitle(o), body, media: o.photos.map((p, i) => ({ name: `Photo ${i + 1}`, type: "image/jpeg", url: p.url })), sentAt: now })
      .onConflictDoNothing();
    await db.update(commsCases).set({ preview: previewOf(o.description) }).where(eq(commsCases.id, caseId));
    await recomputeCase(caseId);
    await db.execute(sql`UPDATE buy_offers SET case_id = ${caseId}::uuid WHERE id = ${id}::uuid`);
  }
  // A missed email must not lose the submission: it is already in the inbox.
  const admin = process.env.ADMIN_EMAIL;
  const alert = alertMail(o, o.photos.map((p) => p.url), `${siteOrigin()}/admin/inbox/${caseId ?? ""}`);
  if (admin && (await sendMail({ site: "fia", to: admin, from: process.env.AUTH_EMAIL_FROM, ...alert }))) {
    await db.execute(sql`UPDATE buy_offers SET alert_sent_at = now() WHERE id = ${id}::uuid`);
  }
  // No automatic email for possible spam: the address may belong to someone who never wrote.
  if (!isPossibleSpam(o) && (await sendMail({ site: o.site, to: o.email, ...confirmMail(o, o.photos.length) }))) {
    await db.execute(sql`UPDATE buy_offers SET confirm_sent_at = now() WHERE id = ${id}::uuid`);
  }
  return { ok: true, caseId };
}

/** Finish submissions whose browser never did (run by the inbox sync). */
export async function finishStaleOffers(): Promise<{ finished: number; errors: string[] }> {
  const out = { finished: 0, errors: [] as string[] };
  if (!(await buyingReady())) return out;
  const stale = await rows(sql`SELECT id FROM buy_offers WHERE status = 'pending' AND created_at < now() - make_interval(mins => ${STALE_MINUTES}) ORDER BY created_at LIMIT 10`);
  for (const r of stale) {
    try {
      const done = await finishOffer(String(r.id));
      if (done.ok) out.finished++;
    } catch (err) {
      out.errors.push(`buy offer ${String(r.id).slice(0, 8)}: ${err instanceof Error ? err.message.slice(0, 160) : String(err)}`);
    }
  }
  return out;
}

export async function offerForCase(caseId: string): Promise<BuyOffer | null> {
  if (!UUID.test(caseId) || !(await buyingReady())) return null;
  const [r] = await rows(sql`SELECT * FROM buy_offers WHERE case_id = ${caseId}::uuid LIMIT 1`);
  return r ? toOffer(r) : null;
}

export async function listOffers(limit = 50): Promise<BuyOffer[]> {
  if (!(await buyingReady())) return [];
  return (await rows(sql`SELECT * FROM buy_offers WHERE status <> 'pending' ORDER BY submitted_at DESC NULLS LAST LIMIT ${limit}`)).map(toOffer);
}

/**
 * The open submission a piece of mail belongs to: same shop, same sender,
 * sent in the last 120 days. Lets a seller's emailed reply join their
 * submission's thread instead of opening a second conversation.
 */
export async function buyCaseForSender(site: string, email: string): Promise<string | null> {
  if (!isBuySite(site) || !(await buyingReady())) return null;
  const [r] = await rows(sql`
    SELECT case_id FROM buy_offers
    WHERE site = ${site} AND seller_email = ${email.trim().toLowerCase()} AND case_id IS NOT NULL AND submitted_at > now() - interval '120 days'
    ORDER BY submitted_at DESC LIMIT 1`);
  return str(r?.case_id);
}

export type ReplyResult = { ok: true } | { ok: false; error: string };

/** Email Todd's reply to the seller of this case — nobody else — and keep it on the thread. */
export async function sendBuyReply(caseId: string, text: string, who: string): Promise<ReplyResult> {
  const problem = replyProblem(text);
  if (problem) return { ok: false, error: problem };
  const o = await offerForCase(caseId);
  if (!o) return { ok: false, error: "This case isn't a seller's submission." };
  const body = text.trim();
  const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const sent = await sendMail({
    site: o.site,
    to: o.email,
    subject: `Re: what you sent to ${BUY_BRAND[o.site].name}`,
    text: body,
    html: `<div style="font-family:system-ui,sans-serif;font-size:15px;color:#1c1a17;white-space:pre-wrap">${esc(body)}</div>`,
  });
  if (!sent) return { ok: false, error: "The email didn't go out. Nothing was sent; you can try again or use “Reply by email”." };
  await db
    .insert(commsMessages)
    .values({ caseId, source: "portal", direction: "out", venueMessageId: `portal:${Date.now()}`, sender: "you", body, sentAt: new Date(), sentBy: who })
    .onConflictDoNothing();
  await db.update(commsCases).set({ draftText: null, draftBy: null, draftAt: null }).where(eq(commsCases.id, caseId));
  await recomputeCase(caseId);
  return { ok: true };
}
