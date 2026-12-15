// Mounts the Claude connector: OAuth endpoints at the root (where the MCP spec puts them), the consent
// pages under /oauth, and the MCP endpoint at /mcp. Adapted from Wildflower Wisdom's connector.
//
// Mount it before the app's own body parsers and catch-all page route. Connector requests come from
// Anthropic's servers, so limits are per signed-in user, not per address.

import express, { type Express, type Request, type Response } from "express";
import { rateLimit } from "express-rate-limit";
import { requireBearerAuth } from "@modelcontextprotocol/sdk/server/auth/middleware/bearerAuth.js";
import { getOAuthProtectedResourceMetadataUrl, mcpAuthMetadataRouter } from "@modelcontextprotocol/sdk/server/auth/router.js";
import { authorizationHandler } from "@modelcontextprotocol/sdk/server/auth/handlers/authorize.js";
import { tokenHandler } from "@modelcontextprotocol/sdk/server/auth/handlers/token.js";
import { clientRegistrationHandler } from "@modelcontextprotocol/sdk/server/auth/handlers/register.js";
import { revocationHandler } from "@modelcontextprotocol/sdk/server/auth/handlers/revoke.js";
import type { OAuthMetadata } from "@modelcontextprotocol/sdk/shared/auth.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { asSystem } from "../db";
import { SCOPE, oauthPagesRouter, oauthProvider } from "./oauth";
import { buildServer, type ConnectorUser } from "./tools";

/** The app's public address. Set APP_BASE_URL in each environment; Replit's domain is the fallback. */
export function appBaseUrl(): string {
  const explicit = process.env.APP_BASE_URL?.replace(/\/$/, "");
  if (explicit) return explicit;
  const domain = process.env.REPLIT_DOMAINS?.split(",")[0];
  return domain ? `https://${domain}` : "http://localhost:5000";
}

async function connectorUser(userId: string): Promise<ConnectorUser | null> {
  if (!/^[0-9a-f-]{36}$/i.test(userId)) return null;
  const [u] = await asSystem((q) => q(
    `SELECT u.id, lower(u.email) AS email,
            EXISTS (SELECT 1 FROM platform_identities i WHERE i.user_id = u.id AND i.email_verified AND i.hosted_domain = 'wildflowerschools.org') AS is_staff
       FROM users u WHERE u.id = $1`, [userId]));
  return u ? { id: u.id, email: u.email, isStaff: u.is_staff } : null;
}

const rpcError = (res: Response, status: number, message: string) => { res.status(status).json({ jsonrpc: "2.0", error: { code: -32000, message }, id: null }); };

export function mountConnector(app: Express): void {
  const base = appBaseUrl();
  const issuer = new URL(base);
  const resource = new URL("/mcp", issuer);
  // The OAuth endpoints live under /oauth, not at the root (the SDK's default), because the site root
  // belongs to MyWildflower, which needs paths such as GET /token. Clients find them from the metadata.
  const ep = (p: string) => new URL(`/oauth/${p}`, issuer).href;
  const metadata: OAuthMetadata = {
    issuer: issuer.href,
    authorization_endpoint: ep("authorize"), token_endpoint: ep("token"), registration_endpoint: ep("register"), revocation_endpoint: ep("revoke"),
    response_types_supported: ["code"], grant_types_supported: ["authorization_code", "refresh_token"], code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["client_secret_post", "none"], revocation_endpoint_auth_methods_supported: ["client_secret_post"],
    scopes_supported: [SCOPE],
  };
  app.use("/oauth", (_req, res, next) => { res.setHeader("Cross-Origin-Opener-Policy", "unsafe-none"); next(); });
  app.use("/oauth/authorize", authorizationHandler({ provider: oauthProvider }));
  // Token renewals for everyone come from the same few addresses, so the per-address default is far too low.
  app.use("/oauth/token", tokenHandler({ provider: oauthProvider, rateLimit: { windowMs: 60_000, limit: 600 } }));
  // A client registers once and keeps its secret; an expiring secret would quietly disconnect everyone.
  app.use("/oauth/register", clientRegistrationHandler({ clientsStore: oauthProvider.clientsStore, clientSecretExpirySeconds: 0, rateLimit: { windowMs: 3600_000, limit: 300 } }));
  app.use("/oauth/revoke", revocationHandler({ provider: oauthProvider }));
  app.use(mcpAuthMetadataRouter({ oauthMetadata: metadata, resourceServerUrl: resource, scopesSupported: [SCOPE], resourceName: "MyWildflower" }));
  const open = (res: Response) => { res.setHeader("access-control-allow-origin", "*"); res.setHeader("cache-control", "no-store"); return res; };
  // Clients look for discovery documents in more than one place; answer the other common one too.
  app.get("/.well-known/oauth-protected-resource", (_req, res) => { open(res).json({ resource: resource.href, authorization_servers: [issuer.href], scopes_supported: [SCOPE], resource_name: "MyWildflower" }); });
  app.get("/.well-known/oauth-authorization-server/mcp", (_req, res) => { open(res).json(metadata); });
  // Anything else under /.well-known is a plain 404, not the web app's HTML page.
  app.use("/.well-known", (_req, res) => { open(res).status(404).json({ error: "not_found" }); });
  app.use("/oauth", oauthPagesRouter);

  const bearer = requireBearerAuth({ verifier: oauthProvider, resourceMetadataUrl: getOAuthProtectedResourceMetadataUrl(resource) });
  const perUser = rateLimit({ windowMs: 60_000, limit: 120, standardHeaders: "draft-8", legacyHeaders: false, keyGenerator: (req) => String((req as Request).auth?.extra?.userId ?? "unknown"), handler: (_req, res) => rpcError(res, 429, "Too many requests. Wait a minute and try again.") });

  // Stateless: a server and transport per request, so autoscaling to zero loses nothing.
  app.post("/mcp", bearer, perUser, express.json({ limit: "1mb" }), async (req: Request, res: Response) => {
    try {
      const user = await connectorUser(String(req.auth?.extra?.userId ?? ""));
      if (!user) { rpcError(res, 401, "This connection is no longer valid. Reconnect MyWildflower."); return; }
      const server = buildServer(user, base);
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
      res.on("close", () => { void transport.close(); void server.close(); });
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (e) {
      console.error("connector request failed:", (e as Error).message);
      if (!res.headersSent) rpcError(res, 500, "MyWildflower could not handle that request.");
    }
  });
  app.get("/mcp", (_req, res) => { res.setHeader("allow", "POST"); rpcError(res, 405, "Use POST."); });
  app.delete("/mcp", (_req, res) => { res.setHeader("allow", "POST"); rpcError(res, 405, "Use POST."); });
}
