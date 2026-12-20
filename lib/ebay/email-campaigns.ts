// eBay Store newsletters ("store email campaigns") — Sell Marketing API,
// email_campaign resource. Same OAuth grant and scope (sell.marketing) as
// the markdown sales in sell-api.ts.
//
// The check* functions only read; they answer the Phase 0 questions in
// claude/ebay-newsletter-storefront.md. The three functions at the bottom
// (createCampaign, deleteCampaign, getCampaign) are the only ones that can
// change anything on eBay, and only lib/ebay/newsletters.ts calls them, on
// Todd's approval.
//
// eBay's reference pages give the paths but not every query format, so the
// campaign list tries a short list of spellings and reports which one eBay
// accepted. Raw replies are kept so the checks page can show exactly what
// came back.

import { sellApi, SellApiError, SellApiNoTokenError } from "./sell-api";

const BASE = "/sell/marketing/v1/email_campaign";

import {
  EMAIL_CAMPAIGN_TYPES,
  EMAIL_CAMPAIGN_LABELS,
  campaignListQueries,
  reportQueries,
  firstArray,
  ebayErrorText,
  type CheckResult,
  type EmailCampaignType,
} from "./email-campaigns-core";

export * from "./email-campaigns-core";

function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

async function check(label: string, request: string): Promise<CheckResult> {
  try {
    const body = await sellApi<unknown>(request);
    return { label, request, ok: true, status: 200, body };
  } catch (e) {
    if (e instanceof SellApiError) {
      const body = parse(e.body);
      const said = ebayErrorText(body);
      return { label, request, ok: false, status: e.status, body, error: `eBay said HTTP ${e.status}${said ? ` — ${said}` : ""}` };
    }
    if (e instanceof SellApiNoTokenError) {
      return { label, request, ok: false, status: null, body: null, error: "No eBay sign-in on file. Reconnect at /admin/ebay/sales/connect." };
    }
    return { label, request, ok: false, status: null, body: null, error: e instanceof Error ? e.message : String(e) };
  }
}

/** Audiences eBay offers for one campaign type. */
export function checkAudiences(type: EmailCampaignType): Promise<CheckResult> {
  return check(`Audiences — ${EMAIL_CAMPAIGN_LABELS[type]}`, `${BASE}/audience?emailCampaignType=${type}`);
}

/** Existing campaigns of one type. Stops at the first spelling eBay accepts. */
export async function checkCampaigns(type: EmailCampaignType): Promise<CheckResult> {
  const tried: string[] = [];
  let last: CheckResult | null = null;
  for (const q of campaignListQueries(type)) {
    last = await check(`Campaigns — ${EMAIL_CAMPAIGN_LABELS[type]}`, `${BASE}?${q}`);
    // Only a 400 means "wrong spelling"; anything else is a real answer.
    if (last.ok || last.status !== 400) return last;
    tried.push(`${q} → ${last.error ?? "failed"}`);
  }
  // Every spelling failed: keep what each one was told, for the raw view.
  return { ...last!, body: { tried, lastReply: last!.body } };
}

/** Opens, clicks and sales from newsletters over the last `days` days.
 *  Stops at the first date format eBay accepts. */
export async function checkReport(days = 90): Promise<CheckResult> {
  const tried: string[] = [];
  let last: CheckResult | null = null;
  for (const q of reportQueries(days)) {
    last = await check(`Report — last ${days} days`, `${BASE}/report?${q}`);
    if (last.ok || last.status !== 400) return last;
    tried.push(`${q} → ${last.error ?? "failed"}`);
  }
  return { ...last!, body: { tried, lastReply: last!.body } };
}

/** The email eBay would send for an existing campaign (raw HTML inside). */
export function checkPreview(campaignId: string): Promise<CheckResult> {
  return check(`Preview — campaign ${campaignId}`, `${BASE}/${encodeURIComponent(campaignId)}/email_preview`);
}

export type NewsletterChecks = {
  ranAt: string;
  audiences: CheckResult[];
  campaigns: CheckResult[];
  report: CheckResult;
  /** Preview of the first existing campaign found, if any. */
  preview: CheckResult | null;
};

/** Run every read-only check, one call at a time (about 14 calls). */
export async function runNewsletterChecks(): Promise<NewsletterChecks> {
  const audiences: CheckResult[] = [];
  const campaigns: CheckResult[] = [];
  for (const type of EMAIL_CAMPAIGN_TYPES) {
    audiences.push(await checkAudiences(type));
    campaigns.push(await checkCampaigns(type));
  }
  const report = await checkReport(90);

  let preview: CheckResult | null = null;
  for (const c of campaigns) {
    const first = firstArray(c.body, ["campaigns", "emailCampaigns"])[0];
    const id = first?.emailCampaignId;
    if (typeof id === "string" && id) {
      preview = await checkPreview(id);
      break;
    }
  }
  return { ranAt: new Date().toISOString(), audiences, campaigns, report, preview };
}

// ─── Calls that change eBay ──────────────────────────────────────────────────

export type RemoteCampaign = {
  emailCampaignId?: string;
  emailCampaignStatus?: string;
  emailCampaignType?: string;
  subject?: string;
  scheduleDate?: string;
  [k: string]: unknown;
};

/**
 * Create a newsletter on eBay. The payload must carry a future scheduleDate
 * (lib/ebay/newsletter-core campaignPayload refuses to build one without):
 * eBay sends at once when it is missing.
 */
export async function createCampaign(payload: Record<string, unknown>): Promise<RemoteCampaign> {
  if (typeof payload.scheduleDate !== "string" || !(new Date(payload.scheduleDate).getTime() > Date.now()))
    throw new Error("Refusing to create a newsletter on eBay with no future send time.");
  const body = await sellApi<RemoteCampaign | null>(BASE, { method: "POST", body: payload });
  return body ?? {};
}

/** Remove a newsletter from eBay (used to cancel one that is still scheduled). */
export async function deleteCampaign(campaignId: string): Promise<void> {
  await sellApi<unknown>(`${BASE}/${encodeURIComponent(campaignId)}`, { method: "DELETE" });
}

/** One newsletter as eBay has it now. */
export function getCampaign(campaignId: string): Promise<RemoteCampaign> {
  return sellApi<RemoteCampaign>(`${BASE}/${encodeURIComponent(campaignId)}`);
}

/** The HTML eBay would send for a newsletter that exists there. */
export async function getPreviewHtml(campaignId: string): Promise<string | null> {
  const body = await sellApi<{ content?: string } | null>(`${BASE}/${encodeURIComponent(campaignId)}/email_preview`);
  return body?.content ?? null;
}
