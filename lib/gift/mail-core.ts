// Gift certificates (GIFT-1): the wording of the two emails. Pure, so the
// text can be tested. Everything a customer typed is escaped for HTML.

import { SITES, type SiteKey } from "@/lib/sites";
import { dollars, longDate, maskGiftCode, showGiftCode } from "./core";

export type GiftMailCard = {
  code: string;
  site: SiteKey;
  amountCents: number;
  recipientName: string | null;
  recipientEmail: string | null;
  fromName: string | null;
  message: string | null;
  delivery: "email" | "mail";
  mailTo: Record<string, string | null> | null;
  sendOn: string | null;
  expiresAt: string | null;
};

export type GiftMail = { subject: string; text: string; html: string };

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const host = (url: string) => url.replace(/^https?:\/\/(www\.)?/, "");

/** Where the cart is on each store, for "use it here" links. */
export function giftPageUrl(site: SiteKey): string {
  return `${SITES[site].url}/gift-cards`;
}

function otherStores(site: SiteKey): string {
  return (Object.keys(SITES) as SiteKey[])
    .filter((k) => k !== site && SITES[k].live)
    .map((k) => `${SITES[k].name} (${host(SITES[k].url)})`)
    .join(" and ");
}

/** The fine print, the same on the email and the printed certificate. */
export function giftSmallPrint(c: Pick<GiftMailCard, "site" | "expiresAt">): string {
  const others = otherStores(c.site);
  return [
    `Good for merchandise and shipping at ${host(SITES[c.site].url)}${others ? `, and also at our other shops: ${others}` : ""}.`,
    "Enter the code in the cart. Any amount you don't use stays on the certificate.",
    c.expiresAt ? `Valid through ${longDate(new Date(c.expiresAt))}. No fees, ever.` : "No fees, ever.",
    "Not valid on eBay or other marketplaces. Not redeemable for cash except where the law requires. Treat the code like cash.",
  ].join(" ");
}

/** To the person receiving the gift: the code itself. */
export function recipientMail(c: GiftMailCard): GiftMail {
  const store = SITES[c.site];
  const from = c.fromName?.trim() || "Someone";
  const amount = dollars(c.amountCents);
  const code = showGiftCode(c.code);
  const hello = c.recipientName?.trim() ? `Hello ${c.recipientName.trim()},` : "Hello,";
  const small = giftSmallPrint(c);
  const text = [
    hello,
    "",
    `${from} sent you a ${amount} gift certificate to ${store.name}.`,
    ...(c.message ? ["", `"${c.message}"`] : []),
    "",
    `Your code: ${code}`,
    `Amount: ${amount}`,
    "",
    `To use it, shop at ${store.url} and enter the code in your cart.`,
    "",
    small,
    "",
    `Questions? Just reply to this email.`,
    `${store.name}`,
  ].join("\n");
  const html = `<div style="font-family:Georgia,serif;max-width:560px;margin:0 auto;color:#222">
<p>${esc(hello)}</p>
<p style="font-size:18px"><strong>${esc(from)}</strong> sent you a <strong>${amount}</strong> gift certificate to <strong>${esc(store.name)}</strong>.</p>
${c.message ? `<p style="border-left:3px solid #ccc;padding:4px 12px;font-style:italic;white-space:pre-line">${esc(c.message)}</p>` : ""}
<div style="border:2px dashed #444;border-radius:8px;padding:18px;text-align:center;margin:20px 0">
<div style="font-size:13px;letter-spacing:1px;text-transform:uppercase;color:#666">Gift certificate · ${amount}</div>
<div style="font-family:Consolas,Menlo,monospace;font-size:24px;font-weight:bold;margin-top:8px;letter-spacing:1px">${code}</div>
</div>
<p>To use it, shop at <a href="${store.url}">${esc(host(store.url))}</a> and enter the code in your cart.</p>
<p style="font-size:12px;color:#666;line-height:1.5">${esc(small)}</p>
<p style="font-size:13px">Questions? Just reply to this email.<br/>${esc(store.name)}</p>
</div>`;
  return { subject: `${from} sent you a ${amount} gift certificate to ${store.name}`, text, html };
}

/** How the buyer's confirmation describes where the certificate went. */
export function deliveryLine(c: GiftMailCard): string {
  const who = c.recipientName?.trim() || "your recipient";
  if (c.delivery === "mail") {
    const m = c.mailTo ?? {};
    const where = [m.line1, m.line2, [m.city, m.state].filter(Boolean).join(", "), m.zip].filter(Boolean).join(", ");
    return `We'll print it and mail it to ${who}${where ? ` at ${where}` : ""}, usually the next business day.`;
  }
  if (c.sendOn) return `It will be emailed to ${who} (${c.recipientEmail}) on ${longDate(c.sendOn)}.`;
  return `It was emailed to ${who} (${c.recipientEmail}).`;
}

/** To the buyer: what was sent and where, with the code masked. */
export function buyerMail(cards: GiftMailCard[], buyerName: string | null): GiftMail {
  const store = SITES[cards[0].site];
  const hello = buyerName?.trim() ? `Hello ${buyerName.trim()},` : "Hello,";
  const one = cards.length === 1;
  const lines = cards.map((c) => ({ head: `${dollars(c.amountCents)} gift certificate for ${c.recipientName?.trim() || "your recipient"}`, where: deliveryLine(c), code: maskGiftCode(c.code) }));
  const fix = "If an address is wrong, reply to this email and we'll fix it and send it again.";
  const text = [
    hello,
    "",
    `Thank you! Here is what happened with your gift certificate${one ? "" : "s"} from ${store.name}:`,
    ...lines.flatMap((l) => ["", l.head, l.where, `Code (hidden, only the recipient gets it): ${l.code}`]),
    "",
    fix,
    "",
    store.name,
  ].join("\n");
  const html = `<div style="font-family:Georgia,serif;max-width:560px;margin:0 auto;color:#222">
<p>${esc(hello)}</p>
<p>Thank you! Here is what happened with your gift certificate${one ? "" : "s"} from <strong>${esc(store.name)}</strong>:</p>
${lines.map((l) => `<div style="border:1px solid #ccc;border-radius:8px;padding:12px 16px;margin:12px 0"><div style="font-weight:bold">${esc(l.head)}</div><div>${esc(l.where)}</div><div style="font-size:13px;color:#666;margin-top:6px">Code (hidden, only the recipient gets it): <span style="font-family:Consolas,Menlo,monospace">${l.code}</span></div></div>`).join("\n")}
<p style="font-size:13px">${esc(fix)}</p>
<p style="font-size:13px">${esc(store.name)}</p>
</div>`;
  const subject = one
    ? cards[0].delivery === "mail"
      ? `Your gift certificate for ${cards[0].recipientName?.trim() || "your recipient"} will be mailed`
      : cards[0].sendOn
      ? `Your gift certificate for ${cards[0].recipientName?.trim() || "your recipient"} is scheduled`
      : `Your gift certificate was sent to ${cards[0].recipientName?.trim() || "your recipient"}`
    : `Your ${cards.length} gift certificates from ${store.name}`;
  return { subject, text, html };
}

/** To the buyer when a printed certificate goes in the mail. */
export function mailedMail(c: GiftMailCard, buyerName: string | null): GiftMail {
  const store = SITES[c.site];
  const hello = buyerName?.trim() ? `Hello ${buyerName.trim()},` : "Hello,";
  const who = c.recipientName?.trim() || "your recipient";
  const m = c.mailTo ?? {};
  const where = [m.line1, m.line2, [m.city, m.state].filter(Boolean).join(", "), m.zip].filter(Boolean).join(", ");
  const line = `Your ${dollars(c.amountCents)} gift certificate for ${who} went in the mail today${where ? `, addressed to ${where}` : ""}. It travels by First-Class Mail, which usually takes two to five days.`;
  const text = [hello, "", line, "", `Code (hidden, it is printed on the certificate): ${maskGiftCode(c.code)}`, "", "If it hasn't arrived in ten days, reply to this email and we'll make it right.", "", store.name].join("\n");
  const html = `<div style="font-family:Georgia,serif;max-width:560px;margin:0 auto;color:#222">
<p>${esc(hello)}</p>
<p>${esc(line)}</p>
<p style="font-size:13px;color:#666">Code (hidden, it is printed on the certificate): <span style="font-family:Consolas,Menlo,monospace">${maskGiftCode(c.code)}</span></p>
<p style="font-size:13px">If it hasn't arrived in ten days, reply to this email and we'll make it right.</p>
<p style="font-size:13px">${esc(store.name)}</p>
</div>`;
  return { subject: `Your gift certificate for ${who} is in the mail`, text, html };
}

/** To the buyer when the recipient's email could not be delivered. */
export function bounceBuyerMail(c: GiftMailCard, buyerName: string | null): GiftMail {
  const store = SITES[c.site];
  const hello = buyerName?.trim() ? `Hello ${buyerName.trim()},` : "Hello,";
  const who = c.recipientName?.trim() || "your recipient";
  const lines = [
    `We tried to email your ${dollars(c.amountCents)} gift certificate to ${who} at ${c.recipientEmail}, and the message came back undelivered.`,
    "The certificate is safe and has not been used. Reply to this email with the right address and we'll send it again, or tell us to mail a printed one instead.",
  ];
  const text = [hello, "", ...lines.flatMap((l) => [l, ""]), store.name].join("\n");
  const html = `<div style="font-family:Georgia,serif;max-width:560px;margin:0 auto;color:#222"><p>${esc(hello)}</p>${lines.map((l) => `<p>${esc(l)}</p>`).join("")}<p style="font-size:13px">${esc(store.name)}</p></div>`;
  return { subject: `We couldn't deliver your gift certificate to ${who}`, text, html };
}

/** To Todd for the same bounce. */
export function bounceAdminMail(c: GiftMailCard, buyer: { name: string | null; email: string | null }, status: string): GiftMail {
  const line = `The ${dollars(c.amountCents)} gift certificate for ${c.recipientName ?? "?"} could not be delivered to ${c.recipientEmail} (Resend says: ${status}).`;
  const next = `Bought by ${buyer.name ?? "?"} <${buyer.email ?? "?"}>, who has been told and asked for the right address. Send it again from https://www.foundinalabama.com/admin/gift-cards`;
  return {
    subject: `${SITES[c.site].short} gift certificate email BOUNCED — ${c.recipientEmail}`,
    text: [line, "", next].join("\n"),
    html: `<p><strong>${esc(line)}</strong></p><p>${esc(next)}</p>`,
  };
}

/** To the person who spent a certificate, when money goes back onto it. */
export function refundMail(c: Pick<GiftMailCard, "code" | "site" | "expiresAt">, refundCents: number, balanceCents: number, name: string | null): GiftMail {
  const store = SITES[c.site];
  const hello = name?.trim() ? `Hello ${name.trim()},` : "Hello,";
  const lines = [
    `We've put ${dollars(refundCents)} back on the gift certificate you used (${maskGiftCode(c.code)}).`,
    `It now has ${dollars(balanceCents)} on it${c.expiresAt ? ` and is good through ${longDate(new Date(c.expiresAt))}` : ""}. Use the same code in your cart at ${host(store.url)} or either of our other shops.`,
    "If you no longer have the code, reply to this email and we'll help.",
  ];
  const text = [hello, "", ...lines.flatMap((l) => [l, ""]), store.name].join("\n");
  const html = `<div style="font-family:Georgia,serif;max-width:560px;margin:0 auto;color:#222"><p>${esc(hello)}</p>${lines.map((l) => `<p>${esc(l)}</p>`).join("")}<p style="font-size:13px">${esc(store.name)}</p></div>`;
  return { subject: `${dollars(refundCents)} is back on your gift certificate`, text, html };
}
