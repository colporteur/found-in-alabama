// Lets one of Todd's Vercel apps call another without a shared secret.
// Vercel gives every deployment a short-lived signed token saying which project
// and environment it is (OIDC). The caller sends it; this checks the signature
// against Vercel's public keys and that it is exactly the app we expect,
// running in production. Nothing to create, paste or rotate.
// The same file is used by Sanctify. Pure apart from fetching the public keys.

import { createPublicKey, verify, type JsonWebKey } from "node:crypto";

const TEAM = "colporteurs-projects";
/** Vercel signs with either issuer, depending on the project's setting. */
export const ISSUERS = [`https://oidc.vercel.com/${TEAM}`, "https://oidc.vercel.com"] as const;
export const AUDIENCE = `https://vercel.com/${TEAM}`;
/** The To-Do app's Vercel project. */
export const TODO_PROJECT_ID = "prj_2Sg4ZfGWkvKWjehA2VBiJK6F4U23";

type Key = JsonWebKey & { kid?: string };
export type KeyLoader = (issuer: string) => Promise<Key[]>;

const cache = new Map<string, { at: number; keys: Key[] }>();
const CACHE_MS = 60 * 60_000;

/** Vercel's public keys for one of the two issuers above (never an address taken from the token). */
export const loadKeys: KeyLoader = async (issuer) => {
  const hit = cache.get(issuer);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.keys;
  const res = await fetch(`${issuer}/.well-known/jwks`, { cache: "no-store", signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new Error(`Vercel keys: HTTP ${res.status}`);
  const keys = ((await res.json()) as { keys?: Key[] }).keys ?? [];
  cache.set(issuer, { at: Date.now(), keys });
  return keys;
};

function part(s: string): Record<string, unknown> | null {
  try {
    const v = JSON.parse(Buffer.from(s, "base64url").toString("utf8"));
    return v && typeof v === "object" ? v : null;
  } catch {
    return null;
  }
}

/** True only for a valid, unexpired token from `projectId` running in production. */
export async function isVercelProject(
  authorization: string | null,
  projectId: string,
  opts: { now?: number; load?: KeyLoader } = {},
): Promise<boolean> {
  const token = authorization?.match(/^Bearer\s+(\S+)$/i)?.[1];
  const bits = token?.split(".");
  if (!bits || bits.length !== 3) return false;
  const [h, p, sig] = bits;
  const head = part(h);
  const claims = part(p);
  if (!head || !claims || head.alg !== "RS256" || typeof head.kid !== "string") return false;

  const now = Math.floor((opts.now ?? Date.now()) / 1000);
  const issuer = ISSUERS.find((i) => i === claims.iss);
  if (!issuer || claims.aud !== AUDIENCE) return false;
  if (claims.project_id !== projectId || claims.environment !== "production") return false;
  if (typeof claims.exp !== "number" || claims.exp <= now) return false;
  if (typeof claims.nbf === "number" && claims.nbf > now + 60) return false;

  try {
    const key = (await (opts.load ?? loadKeys)(issuer)).find((k) => k.kid === head.kid);
    if (!key) return false;
    return verify("RSA-SHA256", Buffer.from(`${h}.${p}`), createPublicKey({ key, format: "jwk" }), Buffer.from(sig, "base64url"));
  } catch (err) {
    console.error("[vercel-identity]", err);
    return false;
  }
}
