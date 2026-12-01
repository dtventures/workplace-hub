import type { ConnectorDefinition, ContextItemInput } from "./types";
import { api, hoursAgo } from "./http";

type LinearIssue = { id: string; identifier: string; title: string; url: string; updatedAt: string; dueDate?: string; description?: string; state: { name: string }; team: { name: string }; project?: { name: string } };

const QUERY = `query HubContext {
  viewer { name assignedIssues(first: 30, orderBy: updatedAt, filter: { state: { type: { nin: ["completed", "canceled"] } } }) {
    nodes { id identifier title url updatedAt dueDate description state { name } team { name } project { name } } } }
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
        refs: { project: i.project?.name, status: i.state.name, assignee: "me", due: i.dueDate, team: i.team.name },
      })
    );
  },
  mock(profile, { streams }) {
    if (!streams.includes("issues")) return { accountLabel: profile.name, items: [] };
    const key = (profile.team || "ENG").slice(0, 3).toUpperCase();
    return {
      accountLabel: profile.name,
      items: [
        { externalId: "issue:1", stream: "issues", kind: "issue", title: `${key}-101 Set up dev environment`, body: "Onboarding · Todo", url: "https://linear.app", occurredAt: hoursAgo(5), refs: { project: "Onboarding", status: "Todo", assignee: "me" } },
        { externalId: "issue:2", stream: "issues", kind: "issue", title: `${key}-117 Pair on the ingest pipeline`, body: "Ingest pipeline · Backlog", url: "https://linear.app", occurredAt: hoursAgo(22), refs: { project: "Ingest pipeline", status: "Backlog", assignee: "me", people: ["Priya"] } },
        { externalId: "issue:4", stream: "issues", kind: "issue", title: `${key}-128 Add backpressure to the ingest worker`, body: "Ingest pipeline · In progress · Needed before 2x Northwind volume", url: "https://linear.app", occurredAt: hoursAgo(6), refs: { project: "Ingest pipeline", status: "In progress", assignee: "Priya", due: new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10) } },
        { externalId: "issue:5", stream: "issues", kind: "issue", title: `${key}-131 Northwind launch checklist`, body: "Ingest pipeline · Todo", url: "https://linear.app", occurredAt: hoursAgo(12), refs: { project: "Ingest pipeline", status: "Todo", assignee: "Jordan", customer: "Northwind", due: new Date(Date.now() + 12 * 864e5).toISOString().slice(0, 10) } },
        { externalId: "issue:6", stream: "issues", kind: "issue", title: `${key}-109 Rotate staging database credentials`, body: "Security · Done", url: "https://linear.app", occurredAt: hoursAgo(40), refs: { project: "Security", status: "Done", assignee: "me" } },
        { externalId: "issue:7", stream: "issues", kind: "issue", title: `${key}-133 Update the deploy runbook for make ship`, body: "Ingest pipeline · Backlog", url: "https://linear.app", occurredAt: hoursAgo(4), refs: { project: "Ingest pipeline", status: "Backlog", assignee: "me", due: new Date(Date.now() + 6 * 864e5).toISOString().slice(0, 10) } },
        { externalId: "issue:8", stream: "issues", kind: "issue", title: `${key}-119 Fix flaky ingest integration test`, body: "Ingest pipeline · In review", url: "https://linear.app", occurredAt: hoursAgo(2), refs: { project: "Ingest pipeline", status: "In review", assignee: "Maya" } },
        { externalId: "issue:3", stream: "issues", kind: "issue", title: `${key}-124 Northwind data migration dry run`, body: "Ingest pipeline · Todo · For the Northwind launch", url: "https://linear.app", occurredAt: hoursAgo(9), refs: { project: "Ingest pipeline", status: "Todo", assignee: "me", customer: "Northwind", due: new Date(Date.now() + 9 * 864e5).toISOString().slice(0, 10) } },
      ],
    };
  },
};
