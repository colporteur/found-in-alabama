// Shared frame for Revelry & Reverence's plain pages (about, contact,
// shipping, returns, privacy, we buy): back link, heading, readable column.

import Link from "next/link";
import { rnrHome } from "@/lib/rnr/host";

export default function RnrPolicyPage({
  eyebrow,
  title,
  intro,
  children,
}: {
  eyebrow: string;
  title: string;
  intro?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <article className="container-content py-12">
      <Link href={rnrHome()} className="text-sm text-rnr-ink/60 hover:text-rnr-ink">
        ← All shelves
      </Link>
      <header className="mt-6 mb-8">
        <p className="text-xs uppercase tracking-wider text-rnr-ink/60 mb-3">{eyebrow}</p>
        <h1 className="font-display uppercase text-4xl md:text-5xl leading-tight mb-3">{title}</h1>
        {intro && <p className="text-rnr-ink/75 max-w-prose">{intro}</p>}
      </header>
      <div className="max-w-prose space-y-8 leading-relaxed text-rnr-ink/85">{children}</div>
    </article>
  );
}

export function RnrSection({ heading, children }: { heading: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="font-display uppercase text-2xl mb-2">{heading}</h2>
      {children}
    </section>
  );
}

export const rnrLink = "underline decoration-rnr-yellow decoration-2 underline-offset-2";
