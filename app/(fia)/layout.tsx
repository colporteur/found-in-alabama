// Root layout for the Found in Alabama site (everything except The
// Ephemeral State, which has its own root layout in app/(tes)/).
// Moved here from app/layout.tsx when the repo went multi-site — the
// content is unchanged apart from the globals.css import path.

import type { Metadata } from "next";
import { Inter, Permanent_Marker } from "next/font/google";
import "../globals.css";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import { Analytics } from "@vercel/analytics/next";
import { CartProvider } from "@/components/tes/CartProvider";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const marker = Permanent_Marker({
  weight: "400",
  subsets: ["latin"],
  variable: "--font-marker",
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "Found in Alabama — Estate finds, vintage, books, and small antiques",
    template: "%s · Found in Alabama",
  },
  description:
    "Found in Alabama is a reseller of estate finds, vintage, books, ephemera, and small antiques. We buy collections near Lineville, Alabama.",
  metadataBase: new URL("https://foundinalabama.com"),
  openGraph: {
    title: "Found in Alabama",
    description:
      "Estate finds, vintage, books, and small antiques. We buy collections near Lineville, Alabama.",
    url: "https://foundinalabama.com",
    siteName: "Found in Alabama",
    locale: "en_US",
    type: "website",
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={`${inter.variable} ${marker.variable}`}>
      <body className="bg-brand-paper text-brand-ink font-sans antialiased min-h-screen flex flex-col">
        {/* Phase FIA-SHOP-1: direct checkout. Own storage key, so the
            FIA and TES carts never mix even on a shared origin (local dev). */}
        <CartProvider storageKey="fia_cart_v1">
          <Header />
          <main className="flex-1">{children}</main>
          <Footer />
        </CartProvider>
        <Analytics />
      </body>
    </html>
  );
}
