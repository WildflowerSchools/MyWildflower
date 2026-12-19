// MyWildflower as an OAuth authorization server for the Claude connector.
// Adapted from Wildflower Wisdom's connector (WildflowerSchools/wfwisdom apps/api/src/mcp/oauth.ts).
//
// Claude holds an opaque token that means "this MyWildflower user", issued here after the person signs
// in with Google (the web app's own sign-in) and approves. Every tool call then runs as that user, with
// the same database rules as the web app. Tokens are stored hashed.

import { createHash, randomBytes } from "node:crypto";
import { Router, type Request, type Response } from "express";
import type { OAuthRegisteredClientsStore } from "@modelcontextprotocol/sdk/server/auth/clients.js";
import { InvalidGrantError, InvalidTokenError } from "@modelcontextprotocol/sdk/server/auth/errors.js";
import type { AuthorizationParams, OAuthServerProvider } from "@modelcontextprotocol/sdk/server/auth/provider.js";
import type { AuthInfo } from "@modelcontextprotocol/sdk/server/auth/types.js";
import type { OAuthClientInformationFull, OAuthTokenRevocationRequest, OAuthTokens } from "@modelcontextprotocol/sdk/shared/auth.js";
import { currentUser } from "../auth";
import { asSystem } from "../db";

export const SCOPE = "wildfloweros";
const ACCESS_SECONDS = 3600;
const REFRESH_DAYS = 90;
const GRANT_MINUTES = 15;
const REFRESH_GRACE_SECONDS = 60;

export const hash = (s: string) => createHash("sha256").update(s).digest("hex");
export const rand = (bytes = 32) => randomBytes(bytes).toString("base64url");
export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

const clientsStore: OAuthRegisteredClientsStore = {
  async getClient(clientId) {
    const [row] = await asSystem((q) => q("SELECT info FROM platform_mcp_clients WHERE client_id = $1", [clientId]));
    return row ? (row.info as OAuthClientInformationFull) : undefined;
  },
  async registerClient(client) {
    const full = client as OAuthClientInformationFull;
    await asSystem((q) => q("INSERT INTO platform_mcp_clients(client_id, info) VALUES ($1, $2)", [full.client_id, JSON.stringify(full)]));
    return full;
  },
};

async function issueTokens(clientId: string, userId: string, scopes: string[], resource: string | null): Promise<OAuthTokens> {
  const access = `wos_a_${rand()}`, refresh = `wos_r_${rand()}`;
  const now = Date.now();
  await asSystem(async (q) => {
    await q(`INSERT INTO platform_mcp_tokens(hash, kind, client_id, user_id, scopes, resource, expires_at)
             VALUES ($1, 'access', $3, $4, $5, $6, $7), ($2, 'refresh', $3, $4, $5, $6, $8)`,
      [hash(access), hash(refresh), clientId, userId, scopes, resource, new Date(now + ACCESS_SECONDS * 1000), new Date(now + REFRESH_DAYS * 86400_000)]);
    // Sweep expired rows while we are here; nothing else does.
    await q("DELETE FROM platform_mcp_tokens WHERE expires_at < now() - interval '1 day'");
    await q("DELETE FROM platform_mcp_grants WHERE expires_at < now() - interval '1 day'");
  });
  return { access_token: access, token_type: "Bearer", expires_in: ACCESS_SECONDS, refresh_token: refresh, scope: scopes.join(" ") };
}

export const oauthProvider: OAuthServerProvider = {
  get clientsStore() { return clientsStore; },

  async authorize(client: OAuthClientInformationFull, params: AuthorizationParams, res: Response): Promise<void> {
    const id = rand(24);
    await asSystem((q) => q(`INSERT INTO platform_mcp_grants(id, client_id, redirect_uri, code_challenge, state, scopes, resource, expires_at)
                             VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [id, client.client_id, params.redirectUri, params.codeChallenge, params.state ?? null, params.scopes?.length ? params.scopes : [SCOPE], params.resource?.href ?? null, new Date(Date.now() + GRANT_MINUTES * 60_000)]));
    res.redirect(`/oauth/consent?g=${id}`);
  },

  async challengeForAuthorizationCode(client, authorizationCode) {
    const [g] = await asSystem((q) => q("SELECT code_challenge FROM platform_mcp_grants WHERE code_hash = $1 AND client_id = $2 AND expires_at > now()", [hash(authorizationCode), client.client_id]));
    if (!g) throw new InvalidGrantError("That authorization code is not valid");
    return g.code_challenge;
  },

  async exchangeAuthorizationCode(client, authorizationCode, _codeVerifier, redirectUri) {
    // Claim and read in one statement so two racing exchanges cannot both win.
    const [g] = await asSystem((q) => q(`UPDATE platform_mcp_grants SET used_at = now()
                                          WHERE code_hash = $1 AND client_id = $2 AND used_at IS NULL AND expires_at > now() RETURNING *`, [hash(authorizationCode), client.client_id]));
    if (!g || !g.user_id) throw new InvalidGrantError("That authorization code is not valid");
    if (redirectUri && redirectUri !== g.redirect_uri) throw new InvalidGrantError("The redirect address does not match the one the code was issued for");
    return issueTokens(client.client_id, g.user_id, g.scopes, g.resource);
  },

  async exchangeRefreshToken(client, refreshToken, scopes) {
    const t = await asSystem(async (q) => {
      const [row] = await q("SELECT * FROM platform_mcp_tokens WHERE hash = $1 AND kind = 'refresh' AND client_id = $2 AND expires_at > now() AND revoked_at IS NULL", [hash(refreshToken), client.client_id]);
      if (row) await q(`UPDATE platform_mcp_tokens SET used_at = now(), expires_at = least(expires_at, now() + make_interval(secs => $2)) WHERE hash = $1`, [row.hash, REFRESH_GRACE_SECONDS]);
      return row;
    });
    if (!t) throw new InvalidGrantError("That refresh token is not valid");
    const granted = scopes?.length ? scopes.filter((s) => t.scopes.includes(s)) : t.scopes;
    return issueTokens(client.client_id, t.user_id, granted, t.resource);
  },

  async verifyAccessToken(token: string): Promise<AuthInfo> {
    const [t] = await asSystem((q) => q("SELECT * FROM platform_mcp_tokens WHERE hash = $1 AND kind = 'access' AND expires_at > now() AND revoked_at IS NULL", [hash(token)]));
    if (!t) throw new InvalidTokenError("That access token is not valid or has expired");
    return { token, clientId: t.client_id, scopes: t.scopes, expiresAt: Math.floor(new Date(t.expires_at).getTime() / 1000), ...(t.resource ? { resource: new URL(t.resource) } : {}), extra: { userId: t.user_id } };
  },

  async revokeToken(client: OAuthClientInformationFull, request: OAuthTokenRevocationRequest): Promise<void> {
    await asSystem((q) => q("DELETE FROM platform_mcp_tokens WHERE hash = $1 AND client_id = $2", [hash(request.token), client.client_id]));
  },
};

export function page(title: string, body: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title></head>
<body style="margin:0;background:#f4f6f2;color:#294844;font-family:'Avenir Next',Avenir,'Helvetica Neue',Arial,sans-serif;line-height:1.45">
<main style="max-width:480px;margin:10vh auto;padding:28px;background:#fff;border:1px solid #cbdad4;border-radius:12px">
<h1 style="font-family:Garamond,'Times New Roman',serif;font-weight:500;color:#137070;margin:0 0 12px;font-size:1.7rem">${esc(title)}</h1>${body}</main></body></html>`;
}
const problem = (res: Response, status: number, message: string) => { res.status(status).type("html").send(page("MyWildflower", `<p>${esc(message)}</p><p>Go back to Claude and try connecting again.</p>`)); };

/** The pages a person sees while connecting. Approval is a one-time link only their consent page showed. */
export const oauthPagesRouter = Router();
oauthPagesRouter.use((_req, res, next) => { res.setHeader("cache-control", "no-store"); res.setHeader("referrer-policy", "no-referrer"); next(); });

async function pendingGrant(id: string) {
  const [g] = await asSystem((q) => q("SELECT * FROM platform_mcp_grants WHERE id = $1 AND code_hash IS NULL AND expires_at > now()", [id]));
  return g ?? null;
}

oauthPagesRouter.get("/consent", async (req, res) => {
  try {
    const id = String(req.query.g ?? "");
    const g = id ? await pendingGrant(id) : null;
    if (!g) { problem(res, 400, "This connection request has expired or was already used."); return; }
    const user = currentUser(req);
    if (!user) { res.redirect(`/api/login?next=${encodeURIComponent(`/oauth/consent?g=${id}`)}`); return; }
    const client = await clientsStore.getClient(g.client_id);
    const approve = rand(24);
    await asSystem((q) => q("UPDATE platform_mcp_grants SET approve_hash = $2, user_id = $3 WHERE id = $1", [id, hash(approve), user.dbUserId]));
    const name = client?.client_name?.trim() || "An application";
    const host = new URL(g.redirect_uri).host;
    const display = [user.claims.first_name, user.claims.last_name].filter(Boolean).join(" ") || user.claims.email;
    res.type("html").send(page("Connect to MyWildflower", `
<p><strong>${esc(name)}</strong> is asking to use MyWildflower as you.</p>
<p style="background:#e1f3f0;border-radius:8px;padding:10px 12px;margin:14px 0">${esc(display)}<br><span style="color:#566c66">${esc(user.claims.email)}${user.isStaff ? " · Wildflower Foundation staff" : ""}</span></p>
<p>It can use the MyWildflower connector tools with your permissions, including your facilities projects. If you are a teacher leader, it can also read your school's shared space search in Field Guide. Review each shared change before confirming, especially when choosing a planned school location.</p>
<p style="color:#566c66;font-size:.9rem">After you approve, you will be sent to <strong>${esc(host)}</strong>. Only continue if you started this from Claude.</p>
<p style="display:flex;gap:10px;flex-wrap:wrap;margin:22px 0 0">
<a href="/oauth/approve?g=${encodeURIComponent(id)}&amp;t=${approve}" style="background:#137070;color:#fffdf8;text-decoration:none;font-weight:700;padding:10px 18px;border-radius:8px">Allow</a>
<a href="/oauth/deny?g=${encodeURIComponent(id)}&amp;t=${approve}" style="color:#137070;padding:10px 18px;border:1px solid #cbdad4;border-radius:8px;text-decoration:none">Cancel</a></p>`));
  } catch (e) { console.error("connector consent page failed:", (e as Error).message); problem(res, 500, "Something went wrong while connecting."); }
});

async function decide(req: Request, res: Response, allow: boolean): Promise<void> {
  try {
    const id = String(req.query.g ?? ""), token = String(req.query.t ?? "");
    const g = id ? await pendingGrant(id) : null;
    const user = currentUser(req);
    // The grant has to be this signed-in person's, and the token the one their consent page was given.
    if (!g || !user || g.user_id !== user.dbUserId || !g.approve_hash || g.approve_hash !== hash(token)) { problem(res, 400, "This connection request has expired or was already used."); return; }
    const to = new URL(g.redirect_uri);
    if (g.state) to.searchParams.set("state", g.state);
    if (!allow) {
      await asSystem((q) => q("DELETE FROM platform_mcp_grants WHERE id = $1", [id]));
      to.searchParams.set("error", "access_denied");
      res.redirect(to.href); return;
    }
    const code = rand();
    const [done] = await asSystem((q) => q("UPDATE platform_mcp_grants SET code_hash = $2, approve_hash = NULL, expires_at = now() + interval '5 minutes' WHERE id = $1 AND code_hash IS NULL RETURNING id", [id, hash(code)]));
    if (!done) { problem(res, 400, "This connection request was already used."); return; }
    to.searchParams.set("code", code);
    res.redirect(to.href);
  } catch (e) { console.error("connector approval failed:", (e as Error).message); problem(res, 500, "Something went wrong while connecting."); }
}
oauthPagesRouter.get("/approve", (req, res) => decide(req, res, true));
oauthPagesRouter.get("/deny", (req, res) => decide(req, res, false));

/** Sign every connector out for one person. */
export async function revokeConnectorAccess(userId: string): Promise<number> {
  const rows = await asSystem((q) => q("DELETE FROM platform_mcp_tokens WHERE user_id = $1 RETURNING hash", [userId]));
  return rows.length;
}
