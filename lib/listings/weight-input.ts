// Typed shipping weights (lb + oz boxes) on the listings queue: reading what
// was typed, and showing ounces as "1 lb 4 oz". Pure, so the page and the
// server use the same rules; tested in weight-input.test.mts.

/** 70 lb, the most USPS takes. */
export const MAX_WEIGHT_OZ = 70 * 16;

/** An eBay Standard Envelope can't weigh more than this. */
export const ENVELOPE_MAX_OZ = 3;

/** What the two boxes add up to. Both blank → oz null ("no weight given").
 *  Ounces over 16 are fine (20 oz = 1 lb 4 oz). */
export function readWeight(lb: string, oz: string): { ok: true; oz: number | null } | { ok: false; error: string } {
  const l = lb.trim();
  const o = oz.trim();
  if (!l && !o) return { ok: true, oz: null };
  const num = (v: string) => (v === "" ? 0 : /^(\d+\.?\d*|\.\d+)$/.test(v) ? Number(v) : NaN);
  const total = Math.round((num(l) * 16 + num(o)) * 100) / 100;
  if (!Number.isFinite(total)) return { ok: false, error: "Weight must be a number." };
  if (!(total > 0)) return { ok: false, error: "Weight must be more than 0." };
  if (total > MAX_WEIGHT_OZ) return { ok: false, error: "That's over 70 lb." };
  return { ok: true, oz: total };
}

/** 20 → { lb: "1", oz: "4" }, 1 → { lb: "", oz: "1" }, null → both blank. */
export function weightBoxes(totalOz: number | null): { lb: string; oz: string } {
  if (!totalOz || !(totalOz > 0)) return { lb: "", oz: "" };
  const lb = Math.floor(totalOz / 16);
  const oz = Math.round((totalOz - lb * 16) * 100) / 100;
  return { lb: lb ? String(lb) : "", oz: oz ? String(oz) : "" };
}

/** 1 → "1 oz", 16 → "1 lb", 20 → "1 lb 4 oz". */
export function weightText(totalOz: number): string {
  const { lb, oz } = weightBoxes(totalOz);
  return [lb && `${lb} lb`, oz && `${oz} oz`].filter(Boolean).join(" ") || "0 oz";
}

export const tooHeavyForEnvelope = (profile: string | null, oz: number | null) =>
  profile === "envelope" && oz != null && oz > ENVELOPE_MAX_OZ;

/** Drafts whose weight can still change: anything not yet sent to Nifty.
 *  Approved ones count, because the weight goes out with the draft. */
export const WEIGHT_STATUSES = ["uploading", "ready", "review", "sent_back", "with_claude", "approved", "lot_open"];
