// GIFT-1: the blank paper certificate, three to a US Letter sheet, for a
// gift certificate that is mailed. Todd prints a stack on cardstock, cuts
// on the dashed lines, sticks the DYMO code label (57 x 32 mm) in the box
// and writes in the names, amount and date. Each piece is 8.5 x 3.66 in,
// which fits a #10 envelope without folding.
//
// Plain markup and its own CSS (no Tailwind), so it prints the same
// whatever the admin pages around it look like.

import { SITES, type SiteKey } from "@/lib/sites";
import { giftSmallPrint } from "./mail-core";

const LOGO: Record<SiteKey, { src: string; width: string }> = {
  fia: { src: "/logo.png", width: "1.55in" },
  tes: { src: "/tes/logo-map.png", width: "1.95in" },
  rnr: { src: "/rnr/logo-full.png", width: "2.05in" },
};
const ACCENT: Record<SiteKey, string> = { fia: "#FCC419", tes: "#B9834A", rnr: "#F3B716" };

const host = (url: string) => url.replace(/^https?:\/\/(www\.)?/, "");

export function CertificateSheet({ site }: { site: SiteKey }) {
  const store = SITES[site];
  const small = `${giftSmallPrint({ site, expiresAt: null })} Valid through the date written above.`;
  return (
    <div className="gc-sheet">
      {[0, 1, 2].map((i) => (
        <div key={i} className="gc" style={{ ["--gc-accent" as string]: ACCENT[site] }}>
          <div className="gc-frame">
            <div className="gc-top">
              <div className="gc-logo">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={LOGO[site].src} alt={store.name} style={{ width: LOGO[site].width }} />
              </div>
              <div className="gc-main">
                <p className="gc-title">Gift Certificate</p>
                <p className="gc-store">{store.name}</p>
                <div className="gc-fields">
                  <p className="gc-field gc-wide">
                    <span>To</span>
                    <i />
                  </p>
                  <p className="gc-field gc-wide">
                    <span>From</span>
                    <i />
                  </p>
                  <p className="gc-field gc-wide">
                    <span>Amount&nbsp;$</span>
                    <i />
                  </p>
                  <p className="gc-field gc-wide">
                    <span>Valid through</span>
                    <i />
                  </p>
                </div>
              </div>
              <div className="gc-code">
                <div className="gc-label">
                  <span>code label here</span>
                </div>
                <p className="gc-how">
                  Enter this code in your cart at
                  <br />
                  <b>{host(store.url)}</b>
                </p>
              </div>
            </div>
            <p className="gc-small">{small}</p>
          </div>
        </div>
      ))}
    </div>
  );
}

export const CERTIFICATE_CSS = `
  @page { size: 8.5in 11in; margin: 0; }
  .gc-sheet { width: 8.5in; height: 11in; overflow: hidden; background: #fff; color: #111; font-family: Georgia, "Times New Roman", serif; }
  .gc { box-sizing: border-box; width: 8.5in; height: 3.66in; padding: 0.3in 0.4in; border-bottom: 1px dashed #999; break-inside: avoid; page-break-inside: avoid; }
  .gc:last-child { border-bottom: 0; }
  .gc-frame { box-sizing: border-box; height: 100%; border: 2.5pt solid #111; outline: 1.5pt solid var(--gc-accent); outline-offset: -6pt; padding: 0.17in 0.22in 0.12in; display: flex; flex-direction: column; justify-content: space-between; }
  .gc-top { display: flex; align-items: center; gap: 0.2in; }
  .gc-logo { flex: 0 0 2.05in; display: flex; justify-content: center; }
  .gc-logo img { height: auto; display: block; }
  .gc-main { flex: 1 1 auto; min-width: 0; }
  .gc p { margin: 0; }
  .gc-title { font-size: 21pt; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; line-height: 1; }
  .gc-store { font-size: 10.5pt; font-style: italic; margin-top: 3pt !important; }
  .gc-fields { display: flex; flex-wrap: wrap; column-gap: 0.15in; margin-top: 0.06in; }
  .gc-field { display: flex; align-items: flex-end; gap: 5pt; flex: 1 1 40%; height: 0.3in; font-size: 9.5pt; white-space: nowrap; }
  .gc-field.gc-wide { flex-basis: 100%; }
  .gc-field i { flex: 1 1 auto; border-bottom: 1pt solid #111; margin-bottom: 2pt; }
  .gc-code { flex: 0 0 57mm; text-align: center; }
  .gc-label { box-sizing: border-box; width: 57mm; height: 32mm; border: 1pt dashed #aaa; border-radius: 2mm; display: flex; align-items: center; justify-content: center; }
  .gc-label span { font: 7.5pt Arial, Helvetica, sans-serif; color: #bbb; text-transform: uppercase; letter-spacing: 0.08em; }
  .gc-how { font-size: 8.5pt; line-height: 1.25; margin-top: 4pt !important; }
  .gc-small { font: 6.6pt/1.3 Arial, Helvetica, sans-serif; color: #333; }
  @media print {
    html, body { margin: 0 !important; padding: 0 !important; background: #fff !important; min-height: 0 !important; display: block !important; }
    body header, body footer, body nav, .no-print { display: none !important; }
    .gc-screen { padding: 0 !important; background: #fff !important; }
    .gc-sheet { box-shadow: none !important; margin: 0 !important; }
    * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  }
`;
