"use client";

// Gift certificate codes on the DYMO LabelWriter 330 Turbo, stock 11354
// (57 × 32 mm, landscape): the same printer setup as the coupon and address
// labels. Black on white, heavy type. The code shrinks to fit the width.

import { useEffect, useRef } from "react";

export type GiftLabel = { key: string; /** on screen only */ who: string; amount: string; code: string; through: string };

function fit(root: HTMLElement | null) {
  root?.querySelectorAll<HTMLElement>(".gl").forEach((label) => {
    const code = label.querySelector<HTMLElement>(".gl-code");
    if (!code) return;
    const avail = label.clientWidth - 2 * 9 - 2; // 2.5mm padding each side, a little slack
    let pt = 14;
    code.style.fontSize = `${pt}pt`;
    while (pt > 8 && code.scrollWidth > avail) {
      pt -= 0.25;
      code.style.fontSize = `${pt}pt`;
    }
  });
}

export function GiftLabelSheets({ labels, asked }: { labels: GiftLabel[]; asked: number }) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => fit(root.current), [labels]);
  return (
    <div className="gl-page">
      <style>{CSS}</style>
      <div className="no-print gl-toolbar">
        <button
          type="button"
          disabled={!labels.length}
          onClick={() => {
            fit(root.current);
            window.print();
          }}
        >
          Print {labels.length} label{labels.length === 1 ? "" : "s"}
        </button>
        <span className="gl-hint">
          DYMO LabelWriter 330 Turbo · 11354 (57 × 32 mm) · landscape · margins none · scale 100%. Stick it in the dashed
          box on the blank certificate.
        </span>
      </div>
      {asked > labels.length && (
        <p className="no-print gl-hint">
          {asked - labels.length} of the certificates asked for can&apos;t be printed (held, voided or not found).
        </p>
      )}
      <div ref={root}>
        {labels.map((l) => (
          <div key={l.key} className="gl-wrap">
            <p className="no-print gl-who">{l.who}</p>
            <div className="gl">
              <p className="gl-head">GIFT CERTIFICATE · {l.amount}</p>
              <p className="gl-code">{l.code}</p>
              <p className="gl-fine">Enter this code in your cart</p>
              {l.through && <p className="gl-fine">Valid through {l.through}</p>}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export const CSS = `
  @page { size: 57mm 32mm; margin: 0; }
  .gl-page { font-family: Arial, Helvetica, sans-serif; color: #000; background: #eef2f7; padding: 16px; min-height: 60vh; }
  .gl-toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; margin-bottom: 14px; font-size: 14px; }
  .gl-toolbar button { padding: 6px 18px; border: 0; border-radius: 6px; background: #fcc419; font-weight: 600; cursor: pointer; }
  .gl-toolbar button:disabled { opacity: .5; }
  .gl-hint { font-size: 12px; color: #555; }
  .gl-who { margin: 0 0 3px; font-size: 12px; color: #444; }
  .gl-wrap { margin-bottom: 12px; }
  .gl { width: 57mm; height: 32mm; box-sizing: border-box; padding: 1.8mm 2.5mm; overflow: hidden; background: #fff;
    border: 1px solid #cbd5e1; border-radius: 4px; display: flex; flex-direction: column; justify-content: center;
    align-items: center; text-align: center; }
  .gl p { margin: 0; color: #000; }
  .gl-head { font-size: 10pt; font-weight: 900; line-height: 1.1; letter-spacing: .01em; }
  .gl-code { margin: 1.6mm 0 1.4mm !important; font-family: Consolas, "Courier New", monospace; font-size: 14pt; font-weight: 900;
    letter-spacing: .02em; line-height: 1; white-space: nowrap; }
  .gl-fine { font-size: 7pt; font-weight: 700; line-height: 1.25; }
  @media print {
    html, body { margin: 0 !important; padding: 0 !important; background: #fff !important; min-height: 0 !important; display: block !important; }
    body header, body footer, body nav, .no-print { display: none !important; }
    .gl-page { padding: 0; background: #fff; min-height: 0; }
    .gl-wrap { margin: 0; break-after: page; page-break-after: always; }
    .gl-wrap:last-child { break-after: auto; page-break-after: auto; }
    .gl { border: 0; border-radius: 0; }
  }
`;
