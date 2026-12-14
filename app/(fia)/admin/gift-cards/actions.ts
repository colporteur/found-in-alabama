"use server";

// /admin/gift-cards actions (GIFT-1). Every one checks for a signed-in admin.

import { revalidatePath } from "next/cache";
import { sql } from "drizzle-orm";
import { auth } from "@/auth";
import { db } from "@/db";
import { cleanEmail } from "@/lib/gift/core";
import { voidCard, type GiftCard } from "@/lib/gift/ledger";
import { sendRecipientMail } from "@/lib/gift/mail";
import { setGiftEnabled } from "@/lib/gift/settings";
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

export async function markMailedAction(form: FormData): Promise<void> {
  await admin();
  const id = String(form.get("id") ?? "");
  await db.execute(sql`UPDATE gift_cards SET mailed_at = now() WHERE id = ${id}::uuid AND delivery = 'mail' AND mailed_at IS NULL`);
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

