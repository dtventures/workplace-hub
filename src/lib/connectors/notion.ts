import type { ConnectorDefinition, ContextItemInput } from "./types";
import { api, hoursAgo } from "./http";

type Page = {
  id: string;
  object: "page" | "database";
  url: string;
  last_edited_time: string;
  properties?: Record<string, { type: string; title?: { plain_text: string }[] }>;
  title?: { plain_text: string }[];
};

function pageTitle(p: Page): string {
  if (p.title?.length) return p.title.map((t) => t.plain_text).join("");
  for (const prop of Object.values(p.properties ?? {}))
    if (prop.type === "title" && prop.title?.length) return prop.title.map((t) => t.plain_text).join("");
  return "Untitled";
}

export const notion: ConnectorDefinition = {
  id: "notion",
  name: "Notion",
  category: "Docs & knowledge",
  description: "Pages and databases shared with the hub, most recently edited first.",
  brand: { color: "#000000", monogram: "N" },
  envPrefix: "NOTION",
  docsUrl: "https://developers.notion.com/docs/authorization",
  oauth: {
    authorizeUrl: "https://api.notion.com/v1/oauth/authorize",
    tokenUrl: "https://api.notion.com/v1/oauth/token",
    scopes: [],
    clientAuth: "basic",
    bodyFormat: "json",
    extraAuthorizeParams: { owner: "user" },
    parseToken: (json) => ({
      accessToken: String(json.access_token),
      refreshToken: json.refresh_token ? String(json.refresh_token) : undefined,
      accountLabel: json.workspace_name ? String(json.workspace_name) : undefined,
    }),
  },
  streams: [{ id: "pages", label: "Shared pages", description: "Titles and links of pages you granted access to", defaultEnabled: true, area: "knowledge", defaultVisibility: "team" }],
  async fetchAccountLabel(token) {
    const me = await api<{ bot?: { workspace_name?: string } }>("https://api.notion.com/v1/users/me", token, {
      headers: { "Notion-Version": "2022-06-28" },
    });
    return me.bot?.workspace_name ?? "Notion workspace";
  },
  async fetchContext(token, { streams }) {
    if (!streams.includes("pages")) return [];
    const { results } = await api<{ results: Page[] }>("https://api.notion.com/v1/search", token, {
      headers: { "Notion-Version": "2022-06-28" },
      json: { page_size: 30, sort: { direction: "descending", timestamp: "last_edited_time" } },
    });
    return results.map((p) => ({
      externalId: `${p.object}:${p.id}`,
      stream: "pages",
      kind: "document" as const,
      title: pageTitle(p),
      url: p.url,
      occurredAt: p.last_edited_time,
    }));
  },
  mock(profile, { streams }) {
    if (!streams.includes("pages")) return { accountLabel: "Acme HQ", items: [] };
    return {
      accountLabel: "Acme HQ",
      items: [
        { externalId: "page:1", stream: "pages", kind: "document", title: "Team handbook", body: `How the ${profile.team || "team"} team works`, url: "https://notion.so", occurredAt: hoursAgo(10) },
        { externalId: "page:2", stream: "pages", kind: "document", title: "Q1 planning template", url: "https://notion.so", occurredAt: hoursAgo(30) },
        { externalId: "page:3", stream: "pages", kind: "document", title: "Architecture decision records", url: "https://notion.so", occurredAt: hoursAgo(80) },
        { externalId: "page:5", stream: "pages", kind: "document", title: "Deploy runbook", body: "1. Make sure CI is green on main.\n2. Run `make deploy` from the repo root.\n3. Watch the #deploys channel for the bot's confirmation.\n4. If anything fails, roll back with `make rollback`.", url: "https://notion.so", occurredAt: hoursAgo(400) },
        { externalId: "page:4", stream: "pages", kind: "document", title: "Northwind account plan", body: "Champion: Dana (VP Data). Renewal in Q2. Wants the migration done before launch.", url: "https://notion.so", occurredAt: hoursAgo(15), refs: { customer: "Northwind" } },
      ],
    };
  },
};
