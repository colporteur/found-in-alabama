// /admin/gift-cards/print?site=fia|tes|rnr — blank paper gift certificates
// (GIFT-1), three to a US Letter sheet of cardstock, for certificates that
// are mailed. See lib/gift/certificate.tsx.

import Link from "next/link";
import { CERTIFICATE_CSS, CertificateSheet } from "@/lib/gift/certificate";
import { SITES, SITE_KEYS, type SiteKey } from "@/lib/sites";
import PrintButton from "./PrintButton";

export const dynamic = "force-dynamic";

export default function GiftCertificatePrintPage({ searchParams }: { searchParams: { site?: string } }) {
  const site: SiteKey = SITE_KEYS.find((k) => k === searchParams.site) ?? "fia";
  return (
    <div className="gc-screen bg-slate-200 py-6">
      <style dangerouslySetInnerHTML={{ __html: CERTIFICATE_CSS }} />
      <div className="no-print container-content mb-5 space-y-3">
        <p className="text-xs uppercase tracking-wider text-brand-earth">
          <Link href="/admin/gift-cards" className="hover:underline">
            Gift certificates
          </Link>
        </p>
        <div className="flex flex-wrap items-center gap-3">
          {SITE_KEYS.map((k) => (
            <Link
              key={k}
              href={`/admin/gift-cards/print?site=${k}`}
              className={`px-4 py-2 rounded-md text-sm font-medium ${k === site ? "bg-brand-ink text-white" : "bg-white ring-1 ring-brand-ink/20"}`}
            >
              {SITES[k].name}
            </Link>
          ))}
          <PrintButton />
        </div>
        <p className="text-sm text-brand-ink/70 max-w-3xl">
          Three blank certificates on one sheet of 8.5 × 11 cardstock. In the print window choose Letter paper, Scale
          100% (not &ldquo;Fit to page&rdquo;), Margins None, and turn on Background graphics; set the number of copies
          there. Cut on the two dashed lines. Each piece fits a #10 envelope without folding. The dashed box is the
          size of a DYMO 11354 label.
        </p>
      </div>
      <div className="mx-auto shadow-lg" style={{ width: "8.5in" }}>
        <CertificateSheet site={site} />
      </div>
    </div>
  );
}
