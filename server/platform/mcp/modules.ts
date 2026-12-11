// How another part of the app adds its own tools to the one Claude connector.
//
// A module registers once at startup (for example where it mounts its routes):
//
//   registerConnectorModule({
//     name: "mywildflower",
//     instructions: "Short guidance for Claude on when and how to use these tools.",
//     register(server, ctx) { server.registerTool("mywildflower_find_person", {...}, handler); },
//   });
//
// register() runs for every connector request, as the signed-in person in ctx. The module must apply
// its own access rules for that person: the connector only proves who they are. Tool names should
// start with the module's name. Use the app's own zod (the same copy the MCP SDK uses) for input schemas.

import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { asSystem } from "../db";

export interface ConnectorUser { id: string; email: string; isStaff: boolean }

export interface ConnectorContext {
  /** The person Claude is acting for: app user id (public.users.id), email, and whether they are Foundation staff. */
  user: ConnectorUser;
  /** The site's address, for links back to pages, e.g. https://mywildflower.replit.app */
  base: string;
  /**
   * The person's id in a sign-in provider, or null if they have never signed in that way. For the
   * MyWildflower email sign-in, subjectFor("email") is the MyWildflower user id passed to signIn().
   */
  subjectFor(provider: "email" | "google" | "dev"): Promise<string | null>;
}

export interface ConnectorModule {
  name: string;
  instructions?: string;
  register(server: McpServer, ctx: ConnectorContext): void;
}

const modules: ConnectorModule[] = [];

/** Add (or replace, by name) a module's tools on the connector. */
export function registerConnectorModule(m: ConnectorModule): void {
  const i = modules.findIndex((x) => x.name === m.name);
  if (i >= 0) modules[i] = m; else modules.push(m);
}

export const connectorModules = (): readonly ConnectorModule[] => modules;

export function connectorContext(user: ConnectorUser, base: string): ConnectorContext {
  return {
    user, base,
    async subjectFor(provider) {
      const [r] = await asSystem((q) => q<{ subject: string }>(
        "SELECT subject FROM platform_identities WHERE user_id = $1 AND provider = $2 ORDER BY last_login_at DESC NULLS LAST LIMIT 1", [user.id, provider]));
      return r?.subject ?? null;
    },
  };
}
