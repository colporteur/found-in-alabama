"use client";

// GIFT-1: the gift certificate form on all three stores. It checks the
// fields with the same rules the server uses (lib/gift/core), then puts the
// certificate in the cart. Nothing is charged or sent here; the server
// checks everything again at checkout.

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useCart } from "@/components/tes/CartProvider";
import { GIFT_MAX_CENTS, GIFT_MESSAGE_MAX, GIFT_MIN_CENTS, GIFT_PRESET_CENTS, cleanGiftPurchase, type GiftSite } from "@/lib/gift/core";

type Theme = { label: string; input: string; hint: string; button: string; box: string; chip: string; chipOn: string };
const THEMES: Record<GiftSite, Theme> = {
  fia: {
    label: "block text-sm font-medium mb-1",
    input: "w-full border border-brand-ink/25 rounded-md px-3 py-2 bg-white text-brand-ink focus:outline-none focus:ring-2 focus:ring-brand-yellow",
    hint: "text-sm text-brand-ink/65 mt-1",
    button: "btn-primary disabled:opacity-50 disabled:cursor-not-allowed",
    box: "bg-white border border-brand-ink/10 rounded-lg p-6 md:p-8",
    chip: "px-4 py-2 rounded-md border border-brand-ink/25 bg-white text-sm font-medium hover:bg-brand-paper",
    chipOn: "px-4 py-2 rounded-md border-2 border-brand-ink bg-brand-yellow text-sm font-semibold",
  },
  tes: {
    label: "block text-sm font-medium mb-1 text-tes-ink",
    input: "w-full border border-tes-ink/25 rounded-md px-3 py-2 bg-white text-tes-ink focus:outline-none focus:ring-2 focus:ring-tes-kraft",
    hint: "text-sm text-tes-ink/65 mt-1",
    button: "inline-flex items-center justify-center px-6 py-3 rounded-md bg-tes-ink text-tes-cream font-medium hover:bg-tes-ink/85 transition-colors disabled:opacity-50 disabled:cursor-not-allowed",
    box: "bg-white rounded-xl ring-1 ring-tes-ink/10 p-6 md:p-8",
    chip: "px-4 py-2 rounded-md border border-tes-ink/25 bg-white text-sm font-medium hover:bg-tes-cream",
    chipOn: "px-4 py-2 rounded-md border-2 border-tes-ink bg-tes-kraft text-sm font-semibold",
  },
  rnr: {
    label: "block text-sm font-medium mb-1 text-rnr-ink",
    input: "w-full border border-rnr-ink/25 rounded-md px-3 py-2 bg-white text-rnr-ink focus:outline-none focus:ring-2 focus:ring-rnr-yellow",
    hint: "text-sm text-rnr-ink/65 mt-1",
    button: "inline-flex items-center justify-center px-6 py-3 rounded-md bg-rnr-ink text-rnr-paper font-medium hover:bg-rnr-ink/85 transition-colors disabled:opacity-50 disabled:cursor-not-allowed",
    box: "bg-white rounded-xl ring-1 ring-rnr-ink/10 p-6 md:p-8",
    chip: "px-4 py-2 rounded-md border border-rnr-ink/25 bg-white text-sm font-medium hover:bg-rnr-paper",
    chipOn: "px-4 py-2 rounded-md border-2 border-rnr-ink bg-rnr-yellow text-sm font-semibold",
  },
};

type How = "now" | "date" | "mail";

export default function GiftForm({ site, cartHref, today }: { site: GiftSite; cartHref: string; /** Today in US Central, YYYY-MM-DD. */ today: string }) {
  const t = THEMES[site];
  const router = useRouter();
  const { addGift, gifts } = useCart();
  const [preset, setPreset] = useState<number | "other">(5000);
  const [other, setOther] = useState("");
  const [how, setHow] = useState<How>("now");
  const [f, setF] = useState({ recipientName: "", recipientEmail: "", recipientEmailAgain: "", fromName: "", message: "", sendOn: "", line1: "", line2: "", city: "", state: "", zip: "" });
  const [problem, setProblem] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF((p) => ({ ...p, [k]: e.target.value }));

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (gifts.length >= 5) {
      setProblem("Your cart already has five gift certificates. Check out, then come back for more.");
      return;
    }
    if (how === "date" && !f.sendOn) {
      setProblem("Pick the date to email it on.");
      return;
    }
    const r = cleanGiftPurchase(
      {
        site,
        amount: preset === "other" ? other : preset / 100,
        delivery: how === "mail" ? "mail" : "email",
        recipientName: f.recipientName,
        recipientEmail: f.recipientEmail,
        recipientEmailAgain: f.recipientEmailAgain,
        fromName: f.fromName,
        message: f.message,
        sendOn: how === "date" ? f.sendOn : "",
        mailTo: { line1: f.line1, line2: f.line2, city: f.city, state: f.state, zip: f.zip },
      },
      today
    );
    if (!r.ok) {
      setProblem(r.error);
      return;
    }
    const p = r.purchase;
    addGift({ amount: p.amountCents / 100, delivery: p.delivery, recipientName: p.recipientName, recipientEmail: p.recipientEmail, fromName: p.fromName, message: p.message, sendOn: p.sendOn, mailTo: p.mailTo });
    router.push(cartHref);
  }

  const radio = (value: How, title: string, note: string) => (
    <label className="flex gap-3 items-start cursor-pointer">
      <input type="radio" name="how" checked={how === value} onChange={() => setHow(value)} className="mt-1" />
      <span>
        <span className="block text-sm font-medium">{title}</span>
        <span className={t.hint.replace("mt-1", "")}>{note}</span>
      </span>
    </label>
  );

  return (
    <form onSubmit={submit} className={`${t.box} space-y-6`} noValidate>
      <fieldset>
        <legend className={t.label}>Amount</legend>
        <div className="flex flex-wrap gap-2">
          {GIFT_PRESET_CENTS.map((c) => (
            <button key={c} type="button" onClick={() => setPreset(c)} className={preset === c ? t.chipOn : t.chip} aria-pressed={preset === c}>
              ${c / 100}
            </button>
          ))}
          <button type="button" onClick={() => setPreset("other")} className={preset === "other" ? t.chipOn : t.chip} aria-pressed={preset === "other"}>
            Other
          </button>
        </div>
        {preset === "other" && (
          <div className="mt-3 max-w-[12rem]">
            <label htmlFor="gift-amount" className="sr-only">
              Amount in dollars
            </label>
            <input id="gift-amount" inputMode="decimal" value={other} onChange={(e) => setOther(e.target.value)} placeholder={`${GIFT_MIN_CENTS / 100} to ${GIFT_MAX_CENTS / 100}`} className={t.input} />
            <p className={t.hint}>
              ${GIFT_MIN_CENTS / 100} to ${GIFT_MAX_CENTS / 100}.
            </p>
          </div>
        )}
      </fieldset>

      <div className="grid gap-4 md:grid-cols-2">
        <div>
          <label htmlFor="gift-to" className={t.label}>
            Who is it for?
          </label>
          <input id="gift-to" value={f.recipientName} onChange={set("recipientName")} autoComplete="off" className={t.input} />
        </div>
        <div>
          <label htmlFor="gift-from" className={t.label}>
            From
          </label>
          <input id="gift-from" value={f.fromName} onChange={set("fromName")} autoComplete="name" className={t.input} />
          <p className={t.hint}>Your name, as they know you.</p>
        </div>
      </div>

      <div>
        <label htmlFor="gift-message" className={t.label}>
          A note to go with it (optional)
        </label>
        <textarea id="gift-message" value={f.message} onChange={set("message")} rows={3} maxLength={GIFT_MESSAGE_MAX} className={t.input} />
      </div>

      <fieldset className="space-y-3">
        <legend className={t.label}>How should it get there?</legend>
        {radio("now", "Email it now", "Delivered by email within minutes of payment.")}
        {radio("date", "Email it on a date", "A birthday, Christmas morning, any day in the next year.")}
        {radio("mail", "Mail a printed certificate", "Free. We print it and mail it First-Class, usually the next business day. For a last-minute gift, choose email.")}
      </fieldset>

      {how !== "mail" ? (
        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <label htmlFor="gift-email" className={t.label}>
              Their email address
            </label>
            <input id="gift-email" type="email" value={f.recipientEmail} onChange={set("recipientEmail")} autoComplete="off" className={t.input} />
          </div>
          <div>
            <label htmlFor="gift-email2" className={t.label}>
              Their email address again
            </label>
            <input id="gift-email2" type="email" value={f.recipientEmailAgain} onChange={set("recipientEmailAgain")} autoComplete="off" className={t.input} />
            <p className={t.hint}>The code goes only to this address, so it&rsquo;s worth typing twice.</p>
          </div>
          {how === "date" && (
            <div>
              <label htmlFor="gift-date" className={t.label}>
                Email it on
              </label>
              <input id="gift-date" type="date" min={today} value={f.sendOn} onChange={set("sendOn")} className={t.input} />
              <p className={t.hint}>It goes out that morning, Central time.</p>
            </div>
          )}
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-6">
          <div className="md:col-span-6">
            <label htmlFor="gift-line1" className={t.label}>
              Mail it to: street address
            </label>
            <input id="gift-line1" value={f.line1} onChange={set("line1")} autoComplete="off" className={t.input} />
            <p className={t.hint}>Their address, or yours if you&rsquo;d like to hand it over yourself. United States only.</p>
          </div>
          <div className="md:col-span-6">
            <label htmlFor="gift-line2" className={t.label}>
              Apartment, suite (optional)
            </label>
            <input id="gift-line2" value={f.line2} onChange={set("line2")} autoComplete="off" className={t.input} />
          </div>
          <div className="md:col-span-3">
            <label htmlFor="gift-city" className={t.label}>
              City
            </label>
            <input id="gift-city" value={f.city} onChange={set("city")} autoComplete="off" className={t.input} />
          </div>
          <div className="md:col-span-1">
            <label htmlFor="gift-state" className={t.label}>
              State
            </label>
            <input id="gift-state" value={f.state} onChange={set("state")} maxLength={2} placeholder="AL" autoComplete="off" className={`${t.input} uppercase`} />
          </div>
          <div className="md:col-span-2">
            <label htmlFor="gift-zip" className={t.label}>
              ZIP
            </label>
            <input id="gift-zip" value={f.zip} onChange={set("zip")} inputMode="numeric" autoComplete="off" className={t.input} />
          </div>
        </div>
      )}

      {problem && (
        <p role="alert" className="text-sm bg-red-50 text-red-800 rounded px-3 py-2">
          {problem}
        </p>
      )}
      <div>
        <button type="submit" className={t.button}>
          Add to cart
        </button>
        <p className={t.hint}>You&rsquo;ll get an email confirming it was sent. Only the recipient gets the code.</p>
      </div>
    </form>
  );
}
