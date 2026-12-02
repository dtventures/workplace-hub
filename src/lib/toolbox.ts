import "server-only";
import { z } from "zod";
import { assertPublicUrl } from "./net-guard";
import { htmlToText } from "./html-text";
import { recordEvent, teamOf, type User } from "./repo";
import { createObject, linkObjects, navigate, saveToMemory, searchMemory } from "./memory";
import { objectView } from "./memory-view";
import { addRow, compareRows, createCollection, getCollection } from "./collections";
import { COLLECTION_TEMPLATES, OBJECT_TYPES, RELATIONS, type Relation } from "./ontology";
import { parseLocation } from "./routing";
import { matchSkills } from "./skills";
import { saveFile } from "./drive";
import { randomUUID } from "node:crypto";
import { audit, type Via } from "./audit";

/**
 * The toolbox: built-in tools every skill, workflow and agent can call through the hub
 * (POST /api/v1/tools/<name>). Each runs as the calling user, with their permissions.
 */
export interface ToolDef<S extends z.ZodType = z.ZodType> {
  name: string;
  title: string;
  description: string;
  input: S;
  /** Shown in the UI when a provider key is missing. */
  status?: () => { ready: boolean; note: string };
  run(user: User, input: z.infer<S>): Promise<unknown>;
}

const def = <S extends z.ZodType>(d: ToolDef<S>) => d;

const SEARCH_PROVIDERS = [
  { env: "EXA_API_KEY", name: "Exa" },
  { env: "TAVILY_API_KEY", name: "Tavily" },
  { env: "BRAVE_SEARCH_API_KEY", name: "Brave" },
] as const;

const searchProvider = () => SEARCH_PROVIDERS.find((p) => process.env[p.env]);

type Result = { title: string; url: string; snippet: string };

async function webSearch(query: string, limit: number): Promise<{ provider: string; results: Result[] }> {
  const p = searchProvider();
  if (!p) {
    return {
      provider: "demo",
      results: [
        { title: `Sample result for "${query}"`, url: "https://example.com/", snippet: "Set EXA_API_KEY, TAVILY_API_KEY or BRAVE_SEARCH_API_KEY for real results." },
      ],
    };
  }
  const key = process.env[p.env]!;
  if (p.name === "Exa") {
    const r = await fetch("https://api.exa.ai/search", {
      method: "POST",
      headers: { "x-api-key": key, "Content-Type": "application/json" },
      body: JSON.stringify({ query, numResults: limit, contents: { text: { maxCharacters: 400 } } }),
    });
    if (!r.ok) throw new Error(`Exa ${r.status}`);
    const d = (await r.json()) as { results: { title: string; url: string; text?: string }[] };
    return { provider: "Exa", results: d.results.map((x) => ({ title: x.title, url: x.url, snippet: x.text ?? "" })) };
  }
  if (p.name === "Tavily") {
    const r = await fetch("https://api.tavily.com/search", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ query, max_results: limit }),
    });
    if (!r.ok) throw new Error(`Tavily ${r.status}`);
    const d = (await r.json()) as { results: { title: string; url: string; content: string }[] };
    return { provider: "Tavily", results: d.results.map((x) => ({ title: x.title, url: x.url, snippet: x.content })) };
  }
  const r = await fetch(`https://api.search.brave.com/res/v1/web/search?${new URLSearchParams({ q: query, count: String(limit) })}`, {
    headers: { "X-Subscription-Token": key, Accept: "application/json" },
  });
  if (!r.ok) throw new Error(`Brave ${r.status}`);
  const d = (await r.json()) as { web?: { results: { title: string; url: string; description: string }[] } };
  return { provider: "Brave", results: (d.web?.results ?? []).map((x) => ({ title: x.title, url: x.url, snippet: x.description })) };
}

const MAX_PAGE = 2_000_000;

async function scrape(raw: string): Promise<{ url: string; title: string; text: string; truncated: boolean }> {
  let url = await assertPublicUrl(raw);
  let res: Response | undefined;
  // Follow redirects by hand so every hop passes the guard.
  for (let hop = 0; hop < 5; hop++) {
    res = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(15_000), headers: { "User-Agent": "WorkplaceHubBot/0.1", Accept: "text/html,text/plain,*/*;q=0.5" } });
    const loc = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && loc) {
      url = await assertPublicUrl(new URL(loc, url).toString());
      continue;
    }
    break;
  }
  if (!res || !res.ok) throw new Error(`Fetch failed (${res?.status ?? "no response"})`);
  const type = res.headers.get("content-type") ?? "";
  if (!/text\/|html|json|xml/.test(type)) throw new Error(`Can't read ${type || "this content type"} as text`);
  const reader = res.body!.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (size < MAX_PAGE) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.byteLength;
  }
  await reader.cancel().catch(() => {});
  const raw2 = Buffer.concat(chunks).toString("utf8");
  const { title, text } = type.includes("html") ? htmlToText(raw2) : { title: "", text: raw2 };
  return { url: url.toString(), title, text: text.slice(0, 20_000), truncated: text.length > 20_000 || size >= MAX_PAGE };
}

export const TOOLS = [
  def({
    name: "web.search",
    title: "Web search",
    description: "Search the web and get titles, links and snippets.",
    input: z.object({ query: z.string().min(2).max(400), limit: z.number().int().min(1).max(10).default(5) }),
    status: () => {
      const p = searchProvider();
      return p ? { ready: true, note: `Using ${p.name}` } : { ready: false, note: "Demo results until EXA_API_KEY, TAVILY_API_KEY or BRAVE_SEARCH_API_KEY is set" };
    },
    run: (_u, i) => webSearch(i.query, i.limit),
  }),
  def({
    name: "web.scrape",
    title: "Scrape a page",
    description: "Fetch a public web page and return its readable text.",
    input: z.object({ url: z.url() }),
    status: () => ({ ready: true, note: "Public pages only; private and internal addresses are blocked" }),
    run: (_u, i) => scrape(i.url),
  }),
  def({
    name: "memory.search",
    title: "Search memory",
    description: "Keyword + vector search over the projects, tasks, documents, people, teams, customers and items the caller can see.",
    input: z.object({ query: z.string().min(1).max(400), type: z.enum(OBJECT_TYPES).optional(), limit: z.number().int().min(1).max(50).default(10) }),
    run: async (u, i) => ({ results: await searchMemory(u, i.query, { type: i.type, limit: i.limit }) }),
  }),
  def({
    name: "memory.get",
    title: "Open a memory object",
    description: "One object's properties (including private fields the caller may read), related objects grouped by type, the small databases inside it, and the items it came from.",
    input: z.object({ id: z.string().min(1).max(100) }),
    run: async (u, i) => {
      const o = objectView(u, i.id);
      if (!o) throw Object.assign(new Error("Not found"), { status: 404 });
      return o;
    },
  }),
  def({
    name: "memory.navigate",
    title: "Navigate memory",
    description:
      "Jump to a record by name or id (\"Q4 2026\", \"Ingest pipeline\", \"Northwind\") and get everything linked to it, grouped by type and newest first, in one call. depth 2 also follows its projects, e.g. every meeting, doc and task of every project in a quarter.",
    input: z.object({
      to: z.string().min(1).max(200),
      types: z.array(z.enum(OBJECT_TYPES)).optional(),
      depth: z.union([z.literal(1), z.literal(2)]).default(1),
      limit: z.number().int().min(1).max(100).default(25),
    }),
    run: async (u, i) => {
      const r = navigate(u, i.to, { types: i.types, depth: i.depth, limit: i.limit });
      if (!r) throw Object.assign(new Error(`Nothing called "${i.to}" that you can see`), { status: 404 });
      return r;
    },
  }),
  def({
    name: "memory.create",
    title: "Create a record",
    description: "Create a project, task, document, meeting, plan or customer in a space (org, team:<slug>, user:<your id>, or attendees for a restricted meeting), optionally linked to others.",
    input: z.object({
      type: z.enum(["project", "task", "document", "meeting", "plan", "customer"]),
      title: z.string().min(1).max(200),
      space: z.string().max(120).default("org"),
      props: z.record(z.string(), z.string().max(500)).optional(),
      links: z.array(z.object({ rel: z.enum(Object.keys(RELATIONS) as [Relation, ...Relation[]]), to: z.string().max(100) })).max(20).optional(),
    }),
    run: async (u, i) => createObject(u, { ...i, space: i.space === "private" ? `user:${u.id}` : i.space }),
  }),
  def({
    name: "memory.link",
    title: "Link two records",
    description: "Relate two records: a meeting to its project, a task to a quarterly plan, a project to its DRI, a person to their manager (reports_to).",
    input: z.object({ from: z.string().max(100), rel: z.enum(Object.keys(RELATIONS) as [Relation, ...Relation[]]), to: z.string().max(100) }),
    run: async (u, i) => (linkObjects(u, i.from, i.rel, i.to), { ok: true }),
  }),
  def({
    name: "memory.database",
    title: "Read or add to a database",
    description: "Read a small database inside a record (e.g. a project's draft tracker): its columns and the rows you may see. Pass row to add one, or template + parent to create a database.",
    input: z.object({
      id: z.string().max(100).optional(),
      row: z.record(z.string(), z.string().max(200_000)).optional(),
      parent: z.string().max(100).optional(),
      template: z.enum(Object.keys(COLLECTION_TEMPLATES) as [string, ...string[]]).optional(),
      title: z.string().max(120).optional(),
    }),
    run: async (u, i) => {
      if (!i.id) {
        if (!i.parent) throw new Error("Pass id to read a database, or parent (+ template) to create one");
        return createCollection(u, { parentId: i.parent, template: i.template, title: i.title });
      }
      if (i.row) return addRow(u, i.id, i.row);
      const c = getCollection(u, i.id);
      if (!c) throw Object.assign(new Error("Not found"), { status: 404 });
      return c;
    },
  }),
  def({
    name: "memory.compare",
    title: "Compare two rows",
    description: "What changed between two rows of a database, e.g. draft version 2 and version 5: changed fields and a line diff of long text.",
    input: z.object({ database: z.string().max(100), a: z.string().max(100), b: z.string().max(100) }),
    run: async (u, i) => compareRows(u, i.database, i.a, i.b),
  }),
  def({
    name: "memory.save",
    title: "Save to memory",
    description: "Save knowledge to a location: people/<you>/…, teams/<your team>/… or org/….",
    input: z.object({ location: z.string().min(3).max(300), title: z.string().min(1).max(300), body: z.string().max(50_000).optional() }),
    run: async (u, i) => {
      const route = parseLocation(i.location, { handle: u.handle, team: teamOf(u) });
      if ("error" in route) throw new Error(route.error);
      const { id } = saveToMemory(u, {
        visibility: route.visibility,
        location: route.location,
        source: "agent",
        connectorId: "agent",
        externalId: randomUUID(),
        kind: "memory",
        title: i.title,
        body: i.body,
        occurredAt: new Date().toISOString(),
      });
      recordEvent(u, "context.written", { title: i.title, location: route.location, via: "toolbox" }, route.visibility === "org" ? "org" : "team");
      return { id, location: route.location };
    },
  }),
  def({
    name: "drive.save",
    title: "Save a file to Drive",
    description: "Save generated text or base64 content as a file in the caller's Drive.",
    input: z.object({
      name: z.string().min(1).max(200),
      content: z.string().max(30_000_000),
      encoding: z.enum(["utf8", "base64"]).default("utf8"),
      mime: z.string().max(100).default("text/plain"),
      visibility: z.enum(["private", "team", "org"]).default("private"),
    }),
    run: async (u, i) => {
      const bytes = Buffer.from(i.content, i.encoding);
      const f = await saveFile(u, { name: i.name, type: i.mime, bytes: new Uint8Array(bytes) }, i.visibility);
      return { id: f.id, url: `/api/v1/files/${f.id}`, size: f.size };
    },
  }),
  def({
    name: "skills.match",
    title: "Find a skill",
    description: "Find shared skills that handle a task, best match first.",
    input: z.object({ task: z.string().min(2).max(1000) }),
    run: async (u, i) => ({
      matches: matchSkills(u, i.task).map((m) => ({ id: m.skill.id, name: m.skill.name, score: m.score, autoRoute: m.autoRoute })),
    }),
  }),
];

export const TOOL_NAMES = TOOLS.map((t) => t.name);

export function describeTools() {
  return TOOLS.map((t) => ({
    name: t.name,
    title: t.title,
    description: t.description,
    input_schema: z.toJSONSchema(t.input),
    ...(t.status ? t.status() : { ready: true, note: "" }),
  }));
}

/** Run a tool as `user`. Every call lands in the audit log with where it came from. */
export async function callTool(user: User, name: string, input: unknown, via: Via = "api") {
  const tool = TOOLS.find((t) => t.name === name);
  if (!tool) throw Object.assign(new Error(`Unknown tool ${name}`), { status: 404 });
  const parsed = tool.input.safeParse(input ?? {});
  if (!parsed.success) throw Object.assign(new Error(parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")), { status: 400 });
  // Log what was asked for, not the content written.
  const d = parsed.data as Record<string, unknown>;
  const summary = Object.fromEntries(
    ["query", "type", "id", "url", "location", "title", "name", "task", "visibility"].filter((k) => d[k] !== undefined).map((k) => [k, String(d[k]).slice(0, 200)])
  );
  try {
    const result = await (tool as ToolDef).run(user, parsed.data);
    audit(user, via, `tool.${name}`, null, summary);
    return result;
  } catch (e) {
    audit(user, via, `tool.${name}`, null, { ...summary, error: e instanceof Error ? e.message.slice(0, 200) : "failed" });
    throw e;
  }
}
