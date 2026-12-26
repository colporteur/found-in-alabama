"use client";

// The "We buy" form on both shops (WE-BUY-1): photos, a description and the
// seller's asking price, sent to /api/buy in three steps (fields → each photo
// → finish). Photos are shrunk in the browser first, so a phone's 8 MB
// picture fits through Vercel's 4.5 MB request limit.

import { useEffect, useRef, useState } from "react";
import { FOUND_VIA, FOUND_VIA_LABEL, HANDOVERS, HANDOVER_LABEL, MAX_DESCRIPTION, MAX_PHOTOS, MAX_PHOTO_BYTES, MEDIA_MAIL_RULES_URL, PAY_LABEL, PAY_PREFS, SHIP_SERVICES, SHIP_SERVICE_LABEL, shipEstimate, type BuyShipService, type BuySite, type ShipRates } from "@/lib/buying/core";

type Theme = { label: string; input: string; hint: string; button: string; box: string; error: string; link: string };
const THEMES: Record<BuySite, Theme> = {
  fia: {
    label: "block text-sm font-medium mb-1",
    input: "w-full border border-brand-ink/25 rounded-md px-3 py-2 bg-white text-brand-ink focus:outline-none focus:ring-2 focus:ring-brand-yellow",
    hint: "text-sm text-brand-ink/65 mt-1",
    button: "btn-primary disabled:opacity-50 disabled:cursor-not-allowed",
    box: "bg-white border border-brand-ink/10 rounded-lg p-6 md:p-8",
    error: "text-sm text-red-700 mt-1",
    link: "underline decoration-brand-yellow decoration-2 underline-offset-4",
  },
  tes: {
    label: "block text-sm font-medium mb-1 text-tes-ink",
    input: "w-full border border-tes-ink/25 rounded-md px-3 py-2 bg-white text-tes-ink focus:outline-none focus:ring-2 focus:ring-tes-kraft",
    hint: "text-sm text-tes-ink/65 mt-1",
    button: "inline-flex items-center justify-center px-6 py-3 rounded-md bg-tes-ink text-tes-cream font-medium hover:bg-tes-ink/85 transition-colors disabled:opacity-50 disabled:cursor-not-allowed",
    box: "bg-white rounded-xl ring-1 ring-tes-ink/10 p-6 md:p-8",
    error: "text-sm text-red-700 mt-1",
    link: "underline underline-offset-4",
  },
  rnr: {
    label: "block text-sm font-medium mb-1 text-rnr-ink",
    input: "w-full border border-rnr-ink/25 rounded-md px-3 py-2 bg-white text-rnr-ink focus:outline-none focus:ring-2 focus:ring-rnr-yellow",
    hint: "text-sm text-rnr-ink/65 mt-1",
    button: "inline-flex items-center justify-center px-6 py-3 rounded-md bg-rnr-ink text-rnr-paper font-medium hover:bg-rnr-ink/85 transition-colors disabled:opacity-50 disabled:cursor-not-allowed",
    box: "bg-white rounded-xl ring-1 ring-rnr-ink/10 p-6 md:p-8",
    error: "text-sm text-red-700 mt-1",
    link: "underline decoration-rnr-yellow decoration-2 underline-offset-2",
  },
};

type Picked = { id: string; file: File; preview: string };

/** Shrink a photo to at most 1800px on its long side, as a JPEG. */
async function shrink(file: File): Promise<Blob> {
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, 1800 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close?.();
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.85));
    if (blob && blob.size > 0 && blob.size <= MAX_PHOTO_BYTES) return blob;
  } catch {
    // Falls through to sending the file as it is.
  }
  if (/^image\/(jpeg|png|webp)$/.test(file.type) && file.size <= MAX_PHOTO_BYTES) return file;
  throw new Error(`“${file.name}” couldn't be read. JPEG or PNG photos work best.`);
}

export function SellForm({ site, contactEmail, rates = null }: { site: BuySite; contactEmail: string; /** Rate tables for the shipping estimate (The Ephemeral State). */ rates?: ShipRates | null }) {
  const t = THEMES[site];
  const [photos, setPhotos] = useState<Picked[]>([]);
  const [wantsOffer, setWantsOffer] = useState(false);
  const [price, setPrice] = useState("");
  const [weight, setWeight] = useState("");
  const [service, setService] = useState<BuyShipService>("ground");
  const weightOk = /^\d{1,4}(\.\d)?$/.test(weight.trim()) && Number(weight) > 0;
  const estimate = rates && weightOk ? shipEstimate(weight.trim(), service, rates) : null;
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<{ field: string | null; text: string } | null>(null);
  const [sent, setSent] = useState<{ photos: number; missed: number; confirmed: boolean } | null>(null);
  const opened = useRef(Date.now());
  const fileInput = useRef<HTMLInputElement>(null);
  const doneRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (sent) doneRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [sent]);

  function pick(list: FileList | null) {
    if (!list) return;
    const room = MAX_PHOTOS - photos.length;
    const added = Array.from(list)
      .filter((f) => f.type.startsWith("image/") || /\.(jpe?g|png|webp|heic|heif)$/i.test(f.name))
      .slice(0, room)
      .map((file) => ({ id: `${file.name}-${file.size}-${Math.random().toString(36).slice(2, 8)}`, file, preview: URL.createObjectURL(file) }));
    setPhotos((p) => [...p, ...added]);
    if (fileInput.current) fileInput.current.value = "";
  }

  function remove(id: string) {
    setPhotos((p) => {
      const gone = p.find((x) => x.id === id);
      if (gone) URL.revokeObjectURL(gone.preview);
      return p.filter((x) => x.id !== id);
    });
  }

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setError(null);
    const f = new FormData(e.currentTarget);
    const val = (k: string) => String(f.get(k) ?? "").trim();
    if (photos.length === 0) {
      setError({ field: "photos", text: "Please add at least one photo. One of the whole group is the most useful." });
      return;
    }
    const fields = {
      site,
      name: val("name"),
      email: val("email"),
      city: val("city"),
      state: val("state"),
      zip: val("zip"),
      description: val("description"),
      askingPrice: wantsOffer ? "" : price.trim(),
      wantsOffer,
      shippingIncluded: f.get("shippingIncluded") === "on",
      estWeightLb: val("estWeightLb"),
      shipService: site === "tes" && rates && val("estWeightLb") ? service : "",
      handover: val("handover"),
      payPref: val("payPref"),
      owns: f.get("owns") === "on",
      foundVia: val("foundVia"),
      website: val("website"),
      elapsedMs: Date.now() - opened.current,
    };
    try {
      setBusy("Sending your details…");
      const res = await fetch("/api/buy", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(fields) });
      const j = (await res.json().catch(() => ({}))) as { id?: string | null; token?: string | null; confirmed?: boolean; error?: string; field?: string };
      if (!res.ok) {
        setError({ field: j.field ?? null, text: j.error ?? "That didn't go through. Please try again." });
        return;
      }
      let missed = 0;
      if (j.id && j.token) {
        for (let i = 0; i < photos.length; i++) {
          setBusy(`Sending photo ${i + 1} of ${photos.length}…`);
          try {
            const blob = await shrink(photos[i].file);
            const up = await fetch(`/api/buy/photo?id=${encodeURIComponent(j.id)}&token=${encodeURIComponent(j.token)}`, { method: "POST", headers: { "Content-Type": blob.type || "image/jpeg" }, body: blob });
            if (!up.ok) missed++;
          } catch {
            missed++;
          }
        }
        setBusy("Finishing up…");
        // If this last step is lost, the site finishes the submission itself a little later.
        await fetch("/api/buy/finish", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: j.id, token: j.token }) }).catch(() => null);
      }
      photos.forEach((p) => URL.revokeObjectURL(p.preview));
      setSent({ photos: photos.length - missed, missed, confirmed: j.confirmed !== false });
    } catch {
      setError({ field: null, text: "There was a network problem and nothing was sent. Please try again." });
    } finally {
      setBusy(null);
    }
  }

  if (sent) {
    return (
      <div ref={doneRef} className={t.box} role="status">
        <h3 className="text-xl font-semibold mb-2">Got it. Thank you.</h3>
        <p>
          Your description{sent.photos > 0 ? ` and ${sent.photos} photo${sent.photos === 1 ? "" : "s"}` : ""} came through{sent.confirmed ? ", and a confirmation is on its way to your email" : ""}. I&apos;ll look it over and write back, usually within two days.
        </p>
        {sent.missed > 0 && (
          <p className="mt-2">
            {sent.missed} photo{sent.missed === 1 ? "" : "s"} didn&apos;t upload. You can email {sent.missed === 1 ? "it" : "them"} to {contactEmail}.
          </p>
        )}
        <p className="mt-2">Please don&apos;t ship anything until we&apos;ve agreed on a price.</p>
      </div>
    );
  }

  const err = (field: string) => (error?.field === field ? <p className={t.error}>{error.text}</p> : null);

  return (
    <form onSubmit={submit} className={`${t.box} space-y-5`} noValidate>
      <div className="grid gap-5 md:grid-cols-2">
        <div>
          <label htmlFor="sell-name" className={t.label}>Your name</label>
          <input id="sell-name" name="name" type="text" autoComplete="name" required maxLength={120} className={t.input} />
          {err("name")}
        </div>
        <div>
          <label htmlFor="sell-email" className={t.label}>Email</label>
          <input id="sell-email" name="email" type="email" autoComplete="email" required maxLength={200} className={t.input} />
          {err("email")}
        </div>
      </div>

      <div className="grid gap-5 grid-cols-2 md:grid-cols-4">
        <div className="col-span-2">
          <label htmlFor="sell-city" className={t.label}>Town or city{site === "tes" ? " (optional)" : ""}</label>
          <input id="sell-city" name="city" type="text" autoComplete="address-level2" maxLength={80} className={t.input} />
          {err("city")}
        </div>
        <div>
          <label htmlFor="sell-state" className={t.label}>State</label>
          <input id="sell-state" name="state" type="text" autoComplete="address-level1" maxLength={40} defaultValue={site === "fia" ? "AL" : ""} className={t.input} />
        </div>
        <div>
          <label htmlFor="sell-zip" className={t.label}>ZIP</label>
          <input id="sell-zip" name="zip" type="text" inputMode="numeric" autoComplete="postal-code" maxLength={10} className={t.input} />
          {err("zip")}
        </div>
      </div>

      <div>
        <label htmlFor="sell-description" className={t.label}>What do you have?</label>
        <textarea id="sell-description" name="description" required rows={6} maxLength={MAX_DESCRIPTION} className={t.input} placeholder={site === "tes" ? "What it is, roughly how many pieces, the dates or era if you know them, and anything about condition (mildew, water damage, glued into albums)." : "What it is, roughly how much there is, and anything about condition. If it's an estate or a whole room, say so."} />
        {err("description")}
      </div>

      <div>
        <span className={t.label}>Photos</span>
        <input ref={fileInput} id="sell-photos" type="file" accept="image/*" multiple className="sr-only" onChange={(e) => pick(e.target.files)} />
        {photos.length > 0 && (
          <ul className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 gap-2 mb-3">
            {photos.map((p, i) => (
              <li key={p.id} className="relative">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p.preview} alt={`Photo ${i + 1}`} className="h-24 w-full object-cover rounded border border-black/10" />
                <button type="button" onClick={() => remove(p.id)} aria-label={`Remove photo ${i + 1}`} className="absolute top-1 right-1 h-6 w-6 rounded-full bg-black/70 text-white text-sm leading-6 text-center">
                  ×
                </button>
              </li>
            ))}
          </ul>
        )}
        {photos.length < MAX_PHOTOS && (
          <label htmlFor="sell-photos" className={`${t.link} cursor-pointer font-medium`}>
            {photos.length ? "Add more photos" : "Choose photos"}
          </label>
        )}
        <p className={t.hint}>
          Up to {MAX_PHOTOS}. One of the whole group, then close-ups of your best pieces{site === "tes" ? " and a few backs" : ""}.
        </p>
        {err("photos")}
      </div>

      <div className="grid gap-5 md:grid-cols-2">
        <div>
          <label htmlFor="sell-price" className={t.label}>Your asking price</label>
          <div className="flex items-center gap-2">
            <span aria-hidden="true">$</span>
            <input id="sell-price" type="text" inputMode="decimal" maxLength={12} value={wantsOffer ? "" : price} disabled={wantsOffer} onChange={(e) => setPrice(e.target.value)} className={`${t.input} disabled:opacity-50`} placeholder="for the whole group" />
          </div>
          <label className="flex items-center gap-2 mt-2 text-sm cursor-pointer">
            <input type="checkbox" checked={wantsOffer} onChange={(e) => setWantsOffer(e.target.checked)} className="h-4 w-4" />
            I&apos;m not sure. Make me an offer.
          </label>
          {err("askingPrice")}
        </div>

        {site === "tes" ? (
          <div>
            <label htmlFor="sell-weight" className={t.label}>Estimated weight (optional)</label>
            <div className="flex items-center gap-2">
              <input id="sell-weight" name="estWeightLb" type="text" inputMode="decimal" maxLength={6} value={weight} onChange={(e) => setWeight(e.target.value)} className={t.input} placeholder="a bathroom scale is close enough" />
              <span>lb</span>
            </div>
            {err("estWeightLb")}
            {rates && (
              <fieldset className="mt-3">
                <legend className={t.label}>Shipping estimate (optional)</legend>
                <div className="space-y-1">
                  {SHIP_SERVICES.map((sv) => (
                    <label key={sv} className="flex items-start gap-2 text-sm cursor-pointer">
                      <input type="radio" name="shipServiceChoice" value={sv} checked={service === sv} onChange={() => setService(sv)} className="h-4 w-4 mt-0.5" />
                      <span>{SHIP_SERVICE_LABEL[sv]}</span>
                    </label>
                  ))}
                </div>
                <p className={t.hint}>
                  Media Mail is cheaper, but the Postal Service only allows it for things like books, sheet music and recordings. Postcards, photographs, letters and anything with advertising don&apos;t qualify.{" "}
                  <a href={MEDIA_MAIL_RULES_URL} target="_blank" rel="noopener noreferrer" className={t.link}>What USPS allows by Media Mail</a>
                </p>
                <p className="mt-2 text-sm font-medium" role="status" aria-live="polite">
                  {!weight.trim()
                    ? "Enter a weight to see an estimate."
                    : !weightOk
                      ? "Enter the weight in pounds, like 12."
                      : estimate
                        ? `About $${estimate} by ${SHIP_SERVICE_LABEL[service]}.`
                        : "That's heavier than my rate table goes. I'll work out shipping with you."}
                </p>
                {estimate && <p className={t.hint}>An estimate from my own rate table. Real postage depends on distance and box size.</p>}
              </fieldset>
            )}
            {!wantsOffer && (
              <>
                <label className="flex items-start gap-2 mt-3 text-sm cursor-pointer">
                  <input type="checkbox" name="shippingIncluded" className="h-4 w-4 mt-0.5" />
                  <span>My price includes shipping it to you.</span>
                </label>
                <p className={t.hint}>Leave this unticked if you&apos;d like me to cover shipping. I&apos;ll email you a prepaid label once we agree.</p>
              </>
            )}
          </div>
        ) : (
          <fieldset>
            <legend className={t.label}>How would you hand it over?</legend>
            <div className="space-y-2">
              {HANDOVERS.map((h, i) => (
                <label key={h} className="flex items-start gap-2 text-sm cursor-pointer">
                  <input type="radio" name="handover" value={h} defaultChecked={i === 0} className="h-4 w-4 mt-0.5" />
                  <span>{HANDOVER_LABEL[h]}</span>
                </label>
              ))}
            </div>
            {err("handover")}
          </fieldset>
        )}
      </div>

      <div className="grid gap-5 md:grid-cols-2">
      <div>
        <label htmlFor="sell-pay" className={t.label}>How would you like to be paid?</label>
        <select id="sell-pay" name="payPref" defaultValue="" className={t.input}>
          <option value="">No preference</option>
          {PAY_PREFS.map((p) => (
            <option key={p} value={p}>{PAY_LABEL[p]}</option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor="sell-found" className={t.label}>How did you find us? (optional)</label>
        <select id="sell-found" name="foundVia" defaultValue="" className={t.input}>
          <option value="">Choose one</option>
          {FOUND_VIA.map((v) => (
            <option key={v} value={v}>{FOUND_VIA_LABEL[v]}</option>
          ))}
        </select>
      </div>
      </div>

      {/* Left empty by people; spam bots fill it in. The label tells AI
          assistants, which can read hidden fields, to leave it alone. */}
      <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
        <label htmlFor="sell-website">Leave this blank</label>
        <input id="sell-website" name="website" type="text" tabIndex={-1} autoComplete="off" />
      </div>

      <div>
        <label className="flex items-start gap-2 text-sm cursor-pointer">
          <input type="checkbox" name="owns" className="h-4 w-4 mt-0.5" />
          <span>These items are mine to sell, or I have the owner&apos;s permission to sell them.</span>
        </label>
        {err("owns")}
      </div>

      {error && (error.field === null || !["name", "email", "city", "zip", "description", "photos", "askingPrice", "estWeightLb", "handover", "owns"].includes(error.field)) && (
        <p className={t.error} role="alert">{error.text}</p>
      )}

      <div className="flex flex-wrap items-center gap-4">
        <button type="submit" disabled={!!busy} className={t.button}>
          {busy ? "Sending…" : "Send it to me"}
        </button>
        <span className={t.hint} role="status" aria-live="polite">{busy ?? ""}</span>
      </div>
      <p className={t.hint}>
        Sending this doesn&apos;t commit either of us to anything. Trouble with the form? Email{" "}
        <a href={`mailto:${contactEmail}`} className={t.link}>{contactEmail}</a>.
      </p>
    </form>
  );
}
