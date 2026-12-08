// Revelry & Reverence footer: who sells, where from, and the sister shops.

import Link from "next/link";
import { BUSINESS } from "@/lib/business";
import { rnrPrefix } from "@/lib/rnr/host";
import { SITES } from "@/lib/sites";

export default function RnrFooter() {
  const prefix = rnrPrefix();
  const pages: [string, string][] = [
    ["About", "/about"],
    ["Contact", "/contact"],
    ["Shipping", "/shipping"],
    ["Returns", "/returns"],
    ["Privacy", "/privacy"],
    ["We buy", "/we-buy"],
  ];
  return (
    <footer className="border-t border-rnr-ink/15 mt-16">
      <div className="container-content py-8 text-sm text-rnr-ink/70 flex flex-col sm:flex-row sm:justify-between gap-4">
        <div>
          <p className="font-display uppercase tracking-wide text-rnr-ink">{SITES.rnr.name}</p>
          <p>
            Sold and shipped by {BUSINESS.owner} from {BUSINESS.shipsFrom}.
          </p>
          <p>
            <a href={`mailto:${SITES.rnr.email}`} className="underline">
              {SITES.rnr.email}
            </a>{" "}
            · {BUSINESS.phone}
          </p>
        </div>
        <div>
          <p className="font-display uppercase tracking-wide text-rnr-ink">The store</p>
          <ul>
            {pages.map(([label, path]) => (
              <li key={path}>
                <Link href={`${prefix}${path}`} className="underline">
                  {label}
                </Link>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <p className="font-display uppercase tracking-wide text-rnr-ink">Sister shops</p>
          <p>
            <a href={SITES.tes.url} className="underline">
              {SITES.tes.name}
            </a>{" "}
            · antique paper, state by state
          </p>
          <p>
            <a href={SITES.fia.url} className="underline">
              {SITES.fia.name}
            </a>{" "}
            · the whole store
          </p>
        </div>
      </div>
    </footer>
  );
}
