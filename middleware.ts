// Edge middleware: NextAuth session gating for /admin (unchanged) plus
// hostname routing for The Ephemeral State (theephemeralstate.com).
//
// TES requests are internally rewritten into the /tes route tree, so the
// visitor sees clean URLs (theephemeralstate.com/shop/postcards) while the
// code lives at app/(tes)/tes/*. The FIA site is untouched — its routes
// only render on non-TES hosts.
//
// The /tes/* preview path on foundinalabama.com is retired (Sep 2026):
// TES links no longer carry a host-dependent prefix (lib/tes/host.ts), so
// that path would serve pages whose links point at the FIA shop. Any hit
// on it now 301s to the real domain, which also consolidates whatever
// crawlers still remember the preview URLs. Local preview:
// http://tes.localhost:3000 (a TES host — rewrite applies as in prod).

import NextAuth from "next-auth";
import { authConfig } from "./auth.config";
import { NextResponse } from "next/server";
import { SITES } from "./lib/sites";

const { auth } = NextAuth(authConfig);

/** An invoice QR (?code=TES7K3QX9) remembers the code for checkout, which
 *  applies it automatically (lib/shop/coupons.ts — same cookie name). */
const PROMO_COOKIE = "fia_code";
function rememberCode(res: NextResponse, search: URLSearchParams): NextResponse {
  const code = (search.get("code") ?? "").trim().toUpperCase();
  if (/^(FIA|TES|REV)[A-Z0-9]{4,12}$/.test(code)) {
    res.cookies.set(PROMO_COOKIE, code, { maxAge: 60 * 60 * 24 * 30, path: "/", sameSite: "lax", secure: true, httpOnly: true });
  }
  return res;
}

/** Marks a request that middleware already rewrote into the /tes tree. */
const TES_REWRITE_HEADER = "x-tes-rewrite";

/** Hostnames that serve The Ephemeral State storefront. */
function isTesHost(host: string | null): boolean {
  if (!host) return false;
  const h = host.toLowerCase().split(":")[0];
  return (
    h === "theephemeralstate.com" ||
    h === "www.theephemeralstate.com" ||
    h === "tes.localhost" // local testing: http://tes.localhost:3000
  );
}

/**
 * Hostnames that serve Found in Alabama. The preview-path redirect below
 * keys on THIS, not on "not a TES host": after middleware rewrites a TES
 * request to /tes/*, Vercel serves the rewritten request under the
 * deployment's own *.vercel.app hostname, and keying on "not TES" there
 * bounced it straight back to theephemeralstate.com — an infinite 301
 * loop (2026-09-10).
 */
function isFiaHost(host: string | null): boolean {
  if (!host) return false;
  const h = host.toLowerCase().split(":")[0];
  return h === "foundinalabama.com" || h === "www.foundinalabama.com";
}

/**
 * Hostnames that serve Revelry & Reverence (lib/sites.ts). The storefront
 * is not live yet: these hosts are not connected, and its pages return
 * not-found to anyone who is not a signed-in admin (app/(rnr)/layout.tsx).
 */
function isRnrHost(host: string | null): boolean {
  if (!host) return false;
  return SITES.rnr.hosts.includes(host.toLowerCase().split(":")[0]);
}

/** The short spelling of the R&R domain; it forwards to the full one. */
function isRnrAliasHost(host: string | null): boolean {
  if (!host) return false;
  const h = host.toLowerCase().split(":")[0];
  return h === "revelryreverence.com" || h === "www.revelryreverence.com";
}

export default auth((req) => {
  const { nextUrl } = req;
  const pathname = nextUrl.pathname;
  const host = req.headers.get("host");

  if (isTesHost(host)) {
    if (!pathname.startsWith("/tes")) {
      // Build the rewrite from the REAL request host, not nextUrl.clone().
      // Inside NextAuth's auth() wrapper, nextUrl carries the AUTH_URL
      // origin (www.foundinalabama.com), so a clone-based rewrite became an
      // external proxy hop to www.foundinalabama.com/tes/* — which is what
      // the FIA-host redirect below then bounced back (loop, 2026-09-10).
      const url = new URL(
        `/tes${pathname === "/" ? "" : pathname}${nextUrl.search}`,
        `https://${host}`
      );
      const headers = new Headers(req.headers);
      headers.set(TES_REWRITE_HEADER, "1");
      return rememberCode(NextResponse.rewrite(url, { request: { headers } }), nextUrl.searchParams);
    }
    return rememberCode(NextResponse.next(), nextUrl.searchParams);
  }

  // A rewritten TES request arriving on any other host (proxy hop) must
  // simply be served, never redirected.
  // Revelry & Reverence: the same host rewrite as TES, into the /rnr tree.
  // Links already carrying /rnr (the pre-launch prefix) pass straight through.
  if (isRnrAliasHost(host)) {
    const target = new URL(pathname, SITES.rnr.url);
    target.search = nextUrl.search;
    return NextResponse.redirect(target, 301);
  }
  if (isRnrHost(host)) {
    if (pathname !== "/rnr" && !pathname.startsWith("/rnr/")) {
      const url = new URL(
        `/rnr${pathname === "/" ? "" : pathname}${nextUrl.search}`,
        `https://${host}`
      );
      const headers = new Headers(req.headers);
      headers.set(TES_REWRITE_HEADER, "1");
      return rememberCode(NextResponse.rewrite(url, { request: { headers } }), nextUrl.searchParams);
    }
    return rememberCode(NextResponse.next(), nextUrl.searchParams);
  }

  if (req.headers.get(TES_REWRITE_HEADER) === "1") {
    return NextResponse.next();
  }

  // Retired preview path on the FIA host → the real TES domain.
  // (Static assets under /tes/*.png etc. never reach middleware — the
  // matcher below excludes any path containing a dot. Deployment-URL and
  // localhost requests fall through and serve /tes/* directly.)
  if (
    isFiaHost(host) &&
    (pathname === "/tes" || pathname.startsWith("/tes/"))
  ) {
    const target = new URL(
      pathname === "/tes" ? "/" : pathname.slice("/tes".length),
      "https://theephemeralstate.com"
    );
    target.search = nextUrl.search;
    return NextResponse.redirect(target, 301);
  }

  // Once R&R is live, its preview path on the FIA domain forwards to the
  // real domain (same as /tes above). Until then /rnr is the admin preview.
  if (
    SITES.rnr.live &&
    isFiaHost(host) &&
    (pathname === "/rnr" || pathname.startsWith("/rnr/"))
  ) {
    const target = new URL(
      pathname === "/rnr" ? "/" : pathname.slice("/rnr".length),
      SITES.rnr.url
    );
    target.search = nextUrl.search;
    return NextResponse.redirect(target, 301);
  }

  return rememberCode(NextResponse.next(), nextUrl.searchParams);
});

export const config = {
  // Everything except API routes, Next internals, and static files
  // (anything with a dot: images, manifest, favicon, fonts, …).
  // /admin auth gating still applies via authConfig's `authorized`.
  matcher: ["/((?!api|_next/static|_next/image|.*\\..*).*)"],
};
