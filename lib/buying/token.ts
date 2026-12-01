// The upload token of a "We buy" submission (WE-BUY-1): lets the browser that
// started one add its photos and finish it — nobody else. Server only.

import { createHmac, timingSafeEqual } from "node:crypto";

export function uploadToken(id: string, secret: string): string {
  return createHmac("sha256", secret).update(`buy-offer:${id}`).digest("hex").slice(0, 40);
}

export function tokenOk(id: string, token: unknown, secret: string): boolean {
  const want = Buffer.from(uploadToken(id, secret));
  const got = Buffer.from(String(token ?? ""));
  return want.length === got.length && timingSafeEqual(want, got);
}
