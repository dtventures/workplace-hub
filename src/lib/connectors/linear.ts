import type { ConnectorDefinition, ContextItemInput } from "./types";
import { api, hoursAgo } from "./http";

type LinearIssue = { id: string; identifier: string; title: string; url: string; updatedAt: string; description?: string; state: { name: string }; team: { name: string } };

const QUERY = `query HubContext {
  viewer { name assignedIssues(first: 30, orderBy: updatedAt, filter: { state: { type: { nin: ["completed", "canceled"] } } }) {
    nodes { id identifier title url updatedAt description state { name } team { name } } } }
}`;

export const linear: ConnectorDefinition = {
  id: "linear",
  name: "Linear",
  category: "Planning",
  description: "Open issues assigned to you across teams.",
  brand: { color: "#5E6AD2", monogram: "Li" },
  envPrefix: "LINEAR",
  docsUrl: "https://developers.linear.app/docs/oauth/authentication",
  oauth: {
    authorizeUrl: "https://linear.app/oauth/authorize",
    tokenUrl: "https://api.linear.app/oauth/token",
    scopes: ["read"],
    scopeSeparator: ",",
    extraAuthorizeParams: { prompt: "consent" },
  },
  streams: [{ id: "issues", label: "Assigned issues", description: "Open issues assigned to you", defaultEnabled: true, area: "work", defaultVisibility: "private" }],
  async fetchAccountLabel(token) {
    const { data } = await api<{ data: { viewer: { name: string; organization?: { name: string } } } }>(
      "https://api.linear.app/graphql",
      token,
      { json: { query: "{ viewer { name } }" } }
    );
    return data.viewer.name;
  },
  async fetchContext(token, { streams }) {
    if (!streams.includes("issues")) return [];
    const { data } = await api<{ data: { viewer: { assignedIssues: { nodes: LinearIssue[] } } } }>(
      "https://api.linear.app/graphql",
      token,
      { json: { query: QUERY } }
    );
    return data.viewer.assignedIssues.nodes.map(
      (i): ContextItemInput => ({
        externalId: `issue:${i.id}`,
        stream: "issues",
        kind: "issue",
        title: `${i.identifier} ${i.title}`,
        body: [i.team.name, i.state.name, i.description?.slice(0, 280)].filter(Boolean).join(" · "),
        url: i.url,
        occurredAt: i.updatedAt,
      })
    );
  },
  mock(profile, { streams }) {
    if (!streams.includes("issues")) return { accountLabel: profile.name, items: [] };
    const key = (profile.team || "ENG").slice(0, 3).toUpperCase();
    return {
      accountLabel: profile.name,
      items: [
        { externalId: "issue:1", stream: "issues", kind: "issue", title: `${key}-101 Set up dev environment`, body: "Onboarding · Todo", url: "https://linear.app", occurredAt: hoursAgo(5) },
        { externalId: "issue:2", stream: "issues", kind: "issue", title: `${key}-117 Pair on the ingest pipeline`, body: "Onboarding · Backlog", url: "https://linear.app", occurredAt: hoursAgo(22) },
      ],
    };
  },
};
