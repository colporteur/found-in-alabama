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
  /** Print the "Thank you for supporting …" footer. */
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
// On Alabama invoices each of these is tried with the thank-you footer and
// then without it (the Alabama Neighbor box already thanks them), so the
// footer goes before the box gets any smaller. Other invoices keep the footer
// unless dropping it is the only way to print a code at all.
// Heights are in px. `bodyPx` is the invoice body WITH the footer. A box
// height of 0 means that box isn't available (no QR code is set up, so the
// traditional box is already the plain one).
export function planCouponLayout(m: {
  bodyPx: number;
  footerPx: number;
  labelPx: number;
  alabama: boolean;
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
  const footers = m.alabama && m.footerPx > 0 ? [true, false] : [true];
  const fits = (footer: boolean, px: number) =>
    px > 0 && couponFits(footer ? m.bodyPx : Math.max(0, m.bodyPx - m.footerPx), px, m.labelPx, SLACK_PX);

  // Best box first; within a box, with the footer and then (Alabama) without.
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
  for (const [available, px, layout] of tiers) {
    if (!available) continue;
    for (const footer of footers) if (fits(footer, px)) return { ...layout, footer };
  }
  // Last resort on other invoices: the code is worth more than the thank-you
  // line, so the footer goes rather than the code.
  if (!m.alabama && m.footerPx > 0 && fits(false, m.smallPx)) return { box: "small", stock: false, snug: false, footer: false };
  return { box: "none", stock: false, snug: false, footer: true };
}
