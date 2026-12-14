"use server";

// /admin/gift-cards actions (GIFT-1). Every one checks for a signed-in admin.

import { revalidatePath } from "next/cache";
import { sql } from "drizzle-orm";
import { auth } from "@/auth";
import { db } from "@/db";
import { cleanEmail } from "@/lib/gift/core";
import { cardsForOrder, holdCard, markMailed, refundToCard, releaseCard, voidCard, type GiftCard } from "@/lib/gift/ledger";
import { sendBuyerMail, sendMailedNotice, sendRecipientMail, sendRefundNotice } from "@/lib/gift/mail";
import { saveGiftReview, setGiftEnabled } from "@/lib/gift/settings";
import { parseCents } from "@/lib/gift/core";
import { revalidateStorefront } from "@/lib/storefront-cache";


async function admin(): Promise<void> {
  const session = await auth();
  if (!session?.user) throw new Error("Not signed in.");
}

async function cardById(id: string): Promise<GiftCard | null> {
  const { adminCards } = await import("@/lib/gift/admin");
  return (await adminCards({ id }))[0] ?? null;
}

export async function setEnabledAction(form: FormData): Promise<void> {
  await admin();
  await setGiftEnabled(form.get("on") === "1");
  // The footers show the link from this setting; refresh the cached pages.
  revalidateStorefront("gift certificates switched");
  revalidatePath("/", "layout");
  revalidatePath("/admin/gift-cards");
}

/** Email the code to the recipient again, optionally to a corrected address. */
export async function resendAction(form: FormData): Promise<void> {
  await admin();
  const id = String(form.get("id") ?? "");
  const typed = String(form.get("email") ?? "").trim();
  const card = await cardById(id);
  if (!card || card.status !== "active") return;
  const email = typed ? cleanEmail(typed) : card.recipientEmail;
  if (!email) return;
  if (email !== card.recipientEmail) {
    await db.execute(sql`UPDATE gift_cards SET recipient_email = ${email}, delivery = 'email' WHERE id = ${id}::uuid`);
  }
  await sendRecipientMail({ ...card, recipientEmail: email, delivery: "email" }, { force: true });
  revalidatePath("/admin/gift-cards");
}

/** A printed certificate went in the mail: note it and tell the buyer. */
export async function markMailedAction(form: FormData): Promise<void> {
  await admin();
  const card = await markMailed(String(form.get("id") ?? ""));
  if (card) await sendMailedNotice(card).catch((err) => console.error("[gift] mailed notice failed", err));
  revalidatePath("/admin/gift-cards");
  revalidatePath("/admin/ship");
}

/** Stop a certificate being spent (and its email, if it has not gone). */
export async function holdAction(form: FormData): Promise<void> {
  await admin();
  const note = String(form.get("note") ?? "").trim().slice(0, 200) || "held by Todd";
  await holdCard(String(form.get("id") ?? ""), note);
  revalidatePath("/admin/gift-cards");
}

/** Take a certificate off hold and send whatever was waiting. */
export async function releaseAction(form: FormData): Promise<void> {
  await admin();
  const card = await releaseCard(String(form.get("id") ?? ""));
  if (card) {
    await sendRecipientMail(card).catch((err) => console.error("[gift] release send failed", err));
    if (card.sourceOrderId) await sendBuyerMail(await cardsForOrder(card.sourceOrderId)).catch((err) => console.error("[gift] release buyer mail failed", err));
  }
  revalidatePath("/admin/gift-cards");
  revalidatePath("/admin/ship");
}

/** When a purchase waits for a look before its certificate is emailed. */
export async function saveReviewAction(form: FormData): Promise<void> {
  await admin();
  const typed = String(form.get("holdAt") ?? "").trim();
  await saveGiftReview({ holdRisk: form.get("holdRisk") === "on", holdAtCents: typed ? parseCents(typed) : null });
  revalidatePath("/admin/gift-cards");
}

export async function voidAction(form: FormData): Promise<void> {
  await admin();
  const id = String(form.get("id") ?? "");
  const note = String(form.get("note") ?? "").trim().slice(0, 200) || "voided by Todd";
  if (form.get("sure") !== "VOID") return;
  await voidCard(id, note);
  revalidatePath("/admin/gift-cards");
}


/** Put money an order took from a certificate back onto it. The Stripe
 *  side of a refund (whatever the card paid) is still done in Stripe. */
export async function refundAction(form: FormData): Promise<void> {
  await admin();
  const cents = parseCents(String(form.get("amount") ?? ""));
  if (!cents) return;
  const r = await refundToCard(String(form.get("tx") ?? ""), cents, "order refunded");
  if (r.ok && form.get("tell") === "on" && r.orderId) {
    const res = (await db.execute(sql`SELECT email, shipping_name FROM tes_orders WHERE id = ${r.orderId}::uuid`)) as { rows?: Record<string, unknown>[] };
    const o = res.rows?.[0];
    if (o?.email) await sendRefundNotice(r.card, String(o.email), (o.shipping_name as string | null) ?? null, cents).catch((err) => console.error("[gift] refund notice failed", err));
  }
  revalidatePath("/admin/gift-cards");
}
