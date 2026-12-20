// /api/mcp — "Ask the business" (Phase 5b): FIA's read-only MCP server for
// the Claude app's custom connector. Streamable HTTP, stateless, JSON
// replies. Every call needs an access token from the connector's sign-in
// (approved by Todd on /admin/connect/authorize).

import { handleRpc } from "@/lib/mcp/protocol";
import { TOOLS } from "@/lib/mcp/tools";
import { hasListings, verifyAccessToken } from "@/lib/mcp/oauth";
import { listingTools } from "@/lib/mcp/listing-tools";
import { lotBuildTools } from "@/lib/mcp/lot-build-tools";
import { guideLinkTools } from "@/lib/mcp/guide-tools";
import { inboxTools } from "@/lib/mcp/inbox-tools";
import { buyTools } from "@/lib/mcp/buy-tools";
import { newsletterTools } from "@/lib/mcp/newsletter-tools";
import { photoOrigins, reviewPanelResources, reviewPanelTools } from "@/lib/mcp/review-panel-tools";
import { siteOrigin } from "@/lib/mcp/oauth-core";
import { CORS, json, preflight } from "@/lib/mcp/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300; // listing_lot_photos rebuilds a lot's grid from dozens of scans

function unauthorized(req: Request, why: string) {
  const meta = `${siteOrigin(req)}/.well-known/oauth-protected-resource`;
  return json({ error: "invalid_token", error_description: why }, 401, {
    "WWW-Authenticate": `Bearer error="invalid_token", error_description="${why}", resource_metadata="${meta}"`,
  });
}

export async function POST(req: Request) {
  const m = (req.headers.get("authorization") ?? "").match(/^Bearer\s+(.+)$/i);
  if (!m) return unauthorized(req, "Sign in required");
  const who = await verifyAccessToken(m[1].trim()).catch(() => null);
  if (!who) return unauthorized(req, "Token expired or revoked");

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, 400);
  }
  // Listing-draft tools only on connections Todd allowed to write drafts.
  // Those connections also get the review panel (an MCP App: a tool plus the
  // ui:// resource holding its HTML).
  const listings = hasListings(who.scope);
  const tools = listings
    ? [...TOOLS, ...listingTools(who.who), ...lotBuildTools(who.who), ...guideLinkTools(who.who), ...inboxTools(who.who), ...buyTools(who.who), ...newsletterTools(who.who), ...reviewPanelTools(who.who, siteOrigin(req))]
    : TOOLS;
  const resources = listings ? reviewPanelResources(photoOrigins()) : [];
  const reply = await handleRpc(body, tools, resources);
  if (reply === null) return new Response(null, { status: 202, headers: CORS });
  return json(reply);
}

// No server-initiated stream and no sessions in this stateless server.
// Without a token, answer 401 so a client probing with GET still finds
// the sign-in metadata.
export async function GET(req: Request) {
  const m = (req.headers.get("authorization") ?? "").match(/^Bearer\s+(.+)$/i);
  if (!m || !(await verifyAccessToken(m[1].trim()).catch(() => null))) return unauthorized(req, "Sign in required");
  return new Response("Method Not Allowed", { status: 405, headers: { ...CORS, Allow: "POST" } });
}
export const DELETE = GET;
export const OPTIONS = preflight;
