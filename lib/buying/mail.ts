// Outgoing email for the "We buy" forms (Resend, same key as the order
// emails). Mail to sellers goes out from the shop's buying@ address with
// replies coming back to it, so the conversation returns to the inbox.
// A failure is reported, never thrown: a missed email must not lose a
// submission.

import { BUY_ADDRESS, BUY_BRAND, type BuySite } from "./core";

export type OutMail = {
  site: BuySite;
  to: string;
  subject: string;
  text: string;
  html: string;
  /** Overrides the shop's buying@ sender (used for the alert to Todd). */
  from?: string | null;
  replyTo?: string | null;
};

export function buyFrom(site: BuySite): string {
  const override =
    site === "fia" ? process.env.FIA_BUY_EMAIL_FROM : site === "rnr" ? process.env.RNR_BUY_EMAIL_FROM : process.env.TES_BUY_EMAIL_FROM;
  return override?.trim() || `${BUY_BRAND[site].name} <${BUY_ADDRESS[site]}>`;
}

export async function sendMail(m: OutMail): Promise<boolean> {
  try {
    const apiKey = process.env.RESEND_API_KEY ?? process.env.AUTH_RESEND_KEY;
    if (!apiKey || !m.to) return false;
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: m.from?.trim() || buyFrom(m.site), to: m.to, reply_to: m.replyTo?.trim() || BUY_ADDRESS[m.site], subject: m.subject, text: m.text, html: m.html }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) console.error(`[buying] email not sent (HTTP ${res.status})`);
    return res.ok;
  } catch (err) {
    console.error("[buying] email failed", err instanceof Error ? err.message : err);
    return false;
  }
}
