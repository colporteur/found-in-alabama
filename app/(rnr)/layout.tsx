// Root layout for Revelry & Reverence (revelryandreverence.com).
// A third root layout: the (rnr) route group has its own <html>/<body>,
// fonts and metadata, independent of the FIA and TES chrome.
//
// NOT LIVE. Until SITES.rnr.live is true the pages are only reachable at
// foundinalabama.com/rnr, and only for a signed-in admin: everyone else
// gets the not-found page, and the pages are marked noindex.

import type { Metadata } from "next";
import { Inter, Oswald } from "next/font/google";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import "../globals.css";
import { auth } from "@/auth";
import { SITES } from "@/lib/sites";
import RnrHeader from "@/components/rnr/RnrHeader";
import RnrFooter from "@/components/rnr/RnrFooter";
import { CartProvider } from "@/components/tes/CartProvider";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const oswald = Oswald({
  weight: ["400", "700"],
  subsets: ["latin"],
  variable: "--font-oswald",
  display: "swap",
});

const SITE = SITES.rnr;
const DESCRIPTION =
  "Records, CDs, movies and sheet music alongside hymnals, Bibles, theology, church history, church cookbooks and church ephemera. From the Found in Alabama family.";

export const metadata: Metadata = {
  title: {
    default: `${SITE.name} — Records, CDs, movies, hymnals, Bibles and church books`,
    template: `%s · ${SITE.name}`,
  },
  description: DESCRIPTION,
  metadataBase: new URL(SITE.url),
  robots: SITE.live ? undefined : { index: false, follow: false },
  icons: {
    icon: [
      { url: "/rnr/favicon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/rnr/favicon.png", sizes: "512x512", type: "image/png" },
    ],
    apple: "/rnr/favicon-192.png",
  },
  manifest: "/rnr/site.webmanifest",
  openGraph: {
    title: SITE.name,
    description: DESCRIPTION,
    url: SITE.url,
    siteName: SITE.name,
    locale: "en_US",
    type: "website",
    images: [{ url: "/rnr/og.png", width: 1200, height: 630, alt: SITE.name }],
  },
};

export default async function RnrRootLayout({ children }: { children: React.ReactNode }) {
  if (!SITE.live) {
    // Reading the request marks every page under this layout as rendered
    // per request, so nothing shown to the signed-in admin is ever cached
    // and served to someone else. (The shop pages ask to be cached; that
    // only takes effect once the store is live and this block is skipped.)
    headers();
    const session = await auth();
    if (!session?.user) notFound();
  }

  return (
    <html lang="en" className={`${inter.variable} ${oswald.variable}`}>
      {/* Shared components (the cart, the gallery) ask for the FIA marker
          font; on this site that name resolves to Oswald. */}
      <body
        className="bg-rnr-paper text-rnr-ink font-sans antialiased min-h-screen flex flex-col"
        style={{ ["--font-marker" as string]: "var(--font-oswald)" }}
      >
        {!SITE.live && (
          <div className="bg-rnr-ink text-rnr-paper text-xs text-center py-1.5 px-3">
            Preview: not live. Only you can see this while signed in.
          </div>
        )}
        {/* Own storage key, so the three sites' carts never mix. */}
        <CartProvider storageKey="rnr_cart_v1">
          <RnrHeader />
          <main className="flex-1">{children}</main>
          <RnrFooter />
        </CartProvider>
      </body>
    </html>
  );
}
