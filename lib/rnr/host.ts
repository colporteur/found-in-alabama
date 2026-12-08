// Link prefix for Revelry & Reverence pages.
//
// The pages live at /rnr/* in the app tree. Before launch they are only
// reachable at foundinalabama.com/rnr (signed-in admin only), so links
// carry the /rnr prefix. At launch SITES.rnr.live flips to true, the
// middleware rewrites revelryandreverence.com/* to /rnr/*, and the prefix
// becomes "". A constant either way, so pages stay cacheable (see the
// history note in lib/tes/host.ts).

import { SITES } from "@/lib/sites";

export function rnrPrefix(): string {
  return SITES.rnr.live ? "" : "/rnr";
}

export function rnrHome(): string {
  return SITES.rnr.live ? "/" : "/rnr";
}
