import { NextResponse } from "next/server";
import { z } from "zod";
import { userForApiToken, type User } from "@/lib/repo";
import { callTool, TOOLS } from "@/lib/toolbox";
import { describeOntology } from "@/lib/ontology";
import { audit } from "@/lib/audit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * MCP server (Streamable HTTP, JSON responses). Point Claude, ChatGPT, Cursor or any MCP client
 * at /api/mcp with `Authorization: Bearer <hub token>`. Every tool runs as the token's owner,
 * so searches return only what that person may see, and every call is in the audit log.
 */

const VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const SERVER = { name: "workplace-hub", title: "Workplace Hub", version: "0.1.0" };
const READ_ONLY = new Set(["web.search", "web.scrape", "memory.search", "memory.get", "memory.navigate", "memory.compare", "skills.match"]);

const mcpName = (n: string) => n.replace(/\./g, "_");

const EXTRA = [
  {
    name: "memory_ontology",
    title: "Memory map",
    description: "The databases in Memory (projects, tasks, documents, meetings, plans, people, teams, customers), how they relate, the spaces that control access, and how to navigate them.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true },
  },
];

function listTools() {
  return [
    ...TOOLS.map((t) => {
      const schema = z.toJSONSchema(t.input) as Record<string, unknown>;
      delete schema.$schema;
      return {
        name: mcpName(t.name),
        title: t.title,
        description: t.description,
        inputSchema: schema,
        annotations: { readOnlyHint: READ_ONLY.has(t.name), openWorldHint: t.name.startsWith("web.") },
      };
    }),
    ...EXTRA,
  ];
}

type Msg = { jsonrpc: "2.0"; id?: string | number | null; method?: string; params?: Record<string, unknown> };
const ok = (id: Msg["id"], result: unknown) => ({ jsonrpc: "2.0", id, result });
const fail = (id: Msg["id"], code: number, message: string) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

async function handle(user: User, m: Msg) {
  switch (m.method) {
    case "initialize": {
      const asked = String(m.params?.protocolVersion ?? "");
      audit(user, "mcp", "mcp.connected", null, { client: (m.params?.clientInfo as { name?: string } | undefined)?.name ?? "unknown" });
      return ok(m.id, {
        protocolVersion: VERSIONS.includes(asked) ? asked : VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER,
        instructions:
          "Your company's shared Memory, organized into databases (projects, tasks, documents, meetings, plans, people, teams, customers) with typed relations. When you know what you're looking for, jump to it with memory_navigate (\"Q4 2026\", a project, a customer) and read what's linked instead of searching; use memory_search otherwise. memory_get opens a record with its databases; memory_compare diffs two rows (e.g. drafts). Call memory_ontology for the full map. Results respect the signed-in person's permissions, including private columns and rows.",
      });
    }
    case "ping":
      return ok(m.id, {});
    case "tools/list":
      return ok(m.id, { tools: listTools() });
    case "tools/call": {
      const name = String(m.params?.name ?? "");
      const args = (m.params?.arguments as Record<string, unknown> | undefined) ?? {};
      if (name === "memory_ontology") return ok(m.id, { content: [{ type: "text", text: JSON.stringify(describeOntology(), null, 2) }], structuredContent: describeOntology() });
      const tool = TOOLS.find((t) => mcpName(t.name) === name);
      if (!tool) return fail(m.id, -32602, `Unknown tool: ${name}`);
      try {
        const result = (await callTool(user, tool.name, args, "mcp")) as Record<string, unknown>;
        return ok(m.id, { content: [{ type: "text", text: JSON.stringify(result, null, 2) }], structuredContent: result, isError: false });
      } catch (e) {
        // Tool errors go back to the model as results so it can correct itself.
        return ok(m.id, { content: [{ type: "text", text: e instanceof Error ? e.message : "Tool failed" }], isError: true });
      }
    }
    default:
      return m.id === undefined ? null : fail(m.id, -32601, `Method not found: ${m.method}`);
  }
}

export async function POST(req: Request) {
  const auth = req.headers.get("authorization");
  const user = auth?.startsWith("Bearer ") ? userForApiToken(auth.slice(7).trim()) : undefined;
  if (!user)
    return NextResponse.json(fail(null, -32001, "Unauthorized. Send Authorization: Bearer <hub token> (create one under Agents)."), {
      status: 401,
      headers: { "WWW-Authenticate": 'Bearer realm="workplace-hub"' },
    });

  const body = await req.json().catch(() => undefined);
  if (body === undefined) return NextResponse.json(fail(null, -32700, "Parse error"), { status: 400 });
  const batch = Array.isArray(body);
  const msgs = (batch ? body : [body]) as Msg[];
  const out = [];
  for (const m of msgs) {
    if (!m || m.jsonrpc !== "2.0" || (typeof m.method !== "string" && m.id === undefined)) {
      out.push(fail(m?.id, -32600, "Invalid request"));
      continue;
    }
    if (!m.method) continue; // a response from the client; nothing to do
    const r = await handle(user, m);
    if (r && m.id !== undefined) out.push(r);
  }
  // Notifications only: accepted, no body.
  if (!out.length) return new Response(null, { status: 202 });
  return NextResponse.json(batch ? out : out[0]);
}

// No server-initiated stream: clients fall back to plain request/response.
export function GET() {
  return new Response("Method Not Allowed", { status: 405, headers: { Allow: "POST" } });
}
export function DELETE() {
  return new Response(null, { status: 405, headers: { Allow: "POST" } });
}
