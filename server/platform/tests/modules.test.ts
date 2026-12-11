import { z } from "zod";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { registerConnectorModule } from "../server/platform/index";
import { buildServer } from "../server/platform/mcp/tools";
registerConnectorModule({ name: "demo", instructions: "DEMO INSTRUCTIONS", register(server, ctx) {
  server.registerTool("demo_whoami", { title: "Who", description: "who", inputSchema: { x: z.string().optional() }, annotations: { readOnlyHint: true } },
    async () => ({ content: [{ type: "text", text: JSON.stringify({ email: ctx.user.email, sub: await ctx.subjectFor("email") }) }] }));
} });
registerConnectorModule({ name: "broken", register() { throw new Error("boom"); } });
const server = buildServer({ id: "00000000-0000-0000-0000-000000000000", email: "a@b.org", isStaff: false }, "https://x.test");
const [a, b] = InMemoryTransport.createLinkedPair(); await server.connect(a);
const c = new Client({ name: "t", version: "1" }); await c.connect(b);
const tools = (await c.listTools()).tools.map((t) => t.name);
console.log("tools", tools.length, tools.includes("demo_whoami"), "instructions has demo:", c.getInstructions()?.includes("DEMO INSTRUCTIONS"));
console.log((await c.callTool({ name: "demo_whoami", arguments: {} })).content);
process.exit(0);
