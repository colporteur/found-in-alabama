// Pure: does the invoice coupon block fit in the room left on the last
// 4 × 6 label? Long invoices flow onto more labels, so only the remainder of
// the last one counts. A little slack covers the page-break rounding.
export function couponFits(bodyPx: number, couponPx: number, labelPx: number, slackPx = 12): boolean {
  if (!(labelPx > 0) || !(couponPx > 0)) return false;
  if (couponPx + slackPx > labelPx) return false;
  const used = bodyPx % labelPx;
  // Exactly full last label: the coupon would start a blank label — skip it.
  if (bodyPx > 0 && used === 0) return false;
  return used + couponPx + slackPx <= labelPx;
}

export type CouponLayout = {
  /** qr = the traditional box with the QR code; plain = the same box without
   *  the QR code (like the DYMO coupon label); small = the smallest box (code
   *  and one line of fine print); none = no code on the label. */
  box: "qr" | "plain" | "small" | "none";
  /** Print the "… in stock today" line (qr and plain boxes only). */
  stock: boolean;
  /** Plain box only: tighter spacing above and inside the box. */
  snug: boolean;
  /** Print the "Thank you for supporting …" footer: only when no code
   *  prints (every coupon box says "Thank you!" itself). */
  footer: boolean;
};

/** Box heights here include the box's top margin, so the slack is small. */
const SLACK_PX = 4;

// Pure: pick the best coupon box that fits on the last label, in this order:
//   1. the traditional box with the QR code (with the stock line, then
//      without it);
//   2. the same box without the QR code: with the stock line, then with the
//      stock line and tighter spacing, then without the stock line;
//   3. the small box (no QR code, no stock line);
//   4. no code (the DYMO label covers it).
// Every box opens with "Thank you!", so the thank-you footer never prints
// with a code: boxes are fitted in the room after the body WITHOUT the
// footer. The footer prints only when no code does.
// Heights are in px. `bodyPx` is the invoice body WITH the footer. A box
// height of 0 means that box isn't available (no QR code is set up, so the
// traditional box is already the plain one).
export function planCouponLayout(m: {
  bodyPx: number;
  footerPx: number;
  labelPx: number;
  /** The QR box without its stock line, and the stock line's extra height. */
  qrPx: number;
  qrStockPx: number;
  /** The plain box without its stock line, and the stock line's extra height. */
  plainPx: number;
  plainStockPx: number;
  /** What the tighter spacing takes off the plain box. */
  snugSavesPx: number;
  smallPx: number;
}): CouponLayout {
  const fits = (px: number) => px > 0 && couponFits(Math.max(0, m.bodyPx - m.footerPx), px, m.labelPx, SLACK_PX);

  // Best box first.
  const snugPx = m.plainPx - m.snugSavesPx;
  const tiers: Array<[boolean, number, Omit<CouponLayout, "footer">]> = [
    [m.qrPx > 0 && m.qrStockPx > 0, m.qrPx + m.qrStockPx, { box: "qr", stock: true, snug: false }],
    [m.qrPx > 0, m.qrPx, { box: "qr", stock: false, snug: false }],
    [m.plainPx > 0 && m.plainStockPx > 0, m.plainPx + m.plainStockPx, { box: "plain", stock: true, snug: false }],
    [m.plainPx > 0 && m.plainStockPx > 0, snugPx + m.plainStockPx, { box: "plain", stock: true, snug: true }],
    [m.plainPx > 0, m.plainPx, { box: "plain", stock: false, snug: false }],
    [m.plainPx > 0, snugPx, { box: "plain", stock: false, snug: true }],
    [m.smallPx > 0, m.smallPx, { box: "small", stock: false, snug: false }],
  ];
  for (const [available, px, layout] of tiers) if (available && fits(px)) return { ...layout, footer: false };
  return { box: "none", stock: false, snug: false, footer: true };
}

/** Pure: the height of the box a layout prints (0 for no code). */
export function couponBoxPx(
  l: CouponLayout,
  m: { qrPx: number; qrStockPx: number; plainPx: number; plainStockPx: number; snugSavesPx: number; smallPx: number }
): number {
  if (l.box === "qr") return m.qrPx + (l.stock ? m.qrStockPx : 0);
  if (l.box === "plain") return m.plainPx - (l.snug ? m.snugSavesPx : 0) + (l.stock ? m.plainStockPx : 0);
  return l.box === "small" ? m.smallPx : 0;
}

// Pure: the "We buy …" line has the lowest priority on the label. The coupon
// is planned first, exactly as if the line weren't there; the line prints
// only when it still fits in the room left after the box that was chosen
// (or after the footer, when there's no code).
export function planInvoiceExtras(
  m: Parameters<typeof planCouponLayout>[0] & { /** 0 = this invoice has no "We buy" line. */ weBuyPx: number; /** The haul story line, last in line for room. 0 = none. */ storyPx?: number }
): CouponLayout & { weBuy: boolean; story: boolean } {
  const layout = planCouponLayout(m);
  const body = (layout.footer ? m.bodyPx : Math.max(0, m.bodyPx - m.footerPx)) + couponBoxPx(layout, m);
  // A code that fit can't have crossed onto another label, so the line is
  // checked against the same label the body ends on.
  const weBuy = m.weBuyPx > 0 && couponFits(body, m.weBuyPx, m.labelPx, SLACK_PX);
  const storyPx = m.storyPx ?? 0;
  return { ...layout, weBuy, story: storyPx > 0 && couponFits(body + (weBuy ? m.weBuyPx : 0), storyPx, m.labelPx, SLACK_PX) };
}

// ─── "Make it all fit" (one invoice at a time, Todd's button) ───────────────

/**
 * How far the rest of the invoice may shrink to make room, step by step.
 * Step 0 is the normal invoice; step 1 only tightens the spacing, logos and
 * photos; later steps also shrink the order's type. The smallest type on the
 * label never goes under 8px (the Zebra prints 203 dots to the inch).
 */
export const ROOM_STEPS = [1, 1, 0.95, 0.9, 0.85, 0.8, 0.75, 0.7] as const;

/**
 * Pure: at the current step, does EVERYTHING (the best coupon box with its
 * QR code and stock line, and the "We buy" line) fit on the last label?
 * "tighter" = shrink a step and measure again. "extra" = nothing left to
 * shrink, so the pieces go on one more label and the invoice prints at its
 * normal size.
 */
export function planForced(
  m: Parameters<typeof planInvoiceExtras>[0],
  step: number
): { result: "fits" | "tighter" | "extra"; layout: CouponLayout & { weBuy: boolean; story: boolean } } {
  const box: CouponLayout["box"] = m.qrPx > 0 ? "qr" : m.plainPx > 0 ? "plain" : "none";
  const coupon: CouponLayout = { box, stock: box !== "none", snug: false, footer: box === "none" };
  const need = couponBoxPx(coupon, m) + m.weBuyPx + (m.storyPx ?? 0);
  const body = coupon.footer ? m.bodyPx : Math.max(0, m.bodyPx - m.footerPx);
  const layout = { ...coupon, weBuy: m.weBuyPx > 0, story: (m.storyPx ?? 0) > 0 };
  if (need <= 0 || couponFits(body, need, m.labelPx, SLACK_PX)) return { result: "fits", layout };
  return { result: step < ROOM_STEPS.length - 1 ? "tighter" : "extra", layout };
}
