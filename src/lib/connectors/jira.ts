import type { ConnectorDefinition, ContextItemInput } from "./types";
import { api, hoursAgo } from "./http";

type Site = { id: string; name: string; url: string };
type JiraIssue = { id: string; key: string; fields: { summary: string; updated: string; status?: { name: string }; project?: { name: string } } };

export const jira: ConnectorDefinition = {
  id: "jira",
  name: "Jira",
  category: "Planning",
  description: "Jira issues assigned to you, via Atlassian Cloud.",
  brand: { color: "#0052CC", monogram: "Ji" },
  envPrefix: "ATLASSIAN",
  docsUrl: "https://developer.atlassian.com/cloud/jira/platform/oauth-2-3lo-apps/",
  oauth: {
    authorizeUrl: "https://auth.atlassian.com/authorize",
    tokenUrl: "https://auth.atlassian.com/oauth/token",
    scopes: ["read:jira-work", "read:jira-user", "offline_access"],
    scopeSeparator: " ",
    bodyFormat: "json",
    extraAuthorizeParams: { audience: "api.atlassian.com", prompt: "consent" },
  },
  streams: [{ id: "issues", label: "Assigned issues", description: "Unresolved issues assigned to you", defaultEnabled: true, area: "work", defaultVisibility: "private" }],
  async fetchAccountLabel(token) {
    const sites = await api<Site[]>("https://api.atlassian.com/oauth/token/accessible-resources", token);
    return sites.map((s) => s.name).join(", ") || "Atlassian";
  },
  async fetchContext(token, { streams }) {
    if (!streams.includes("issues")) return [];
    const sites = await api<Site[]>("https://api.atlassian.com/oauth/token/accessible-resources", token);
    const items: ContextItemInput[] = [];
    for (const site of sites.slice(0, 3)) {
      const qs = new URLSearchParams({
        jql: "assignee = currentUser() AND resolution = Unresolved ORDER BY updated DESC",
        fields: "summary,updated,status,project",
        maxResults: "30",
      });
      const { issues } = await api<{ issues: JiraIssue[] }>(
        `https://api.atlassian.com/ex/jira/${site.id}/rest/api/3/search/jql?${qs}`,
        token
      );
      for (const i of issues)
        items.push({
          externalId: `${site.id}:${i.id}`,
          stream: "issues",
          kind: "issue",
          title: `${i.key} ${i.fields.summary}`,
          body: [i.fields.project?.name, i.fields.status?.name].filter(Boolean).join(" · "),
          url: `${site.url}/browse/${i.key}`,
          occurredAt: i.fields.updated,
          refs: { project: i.fields.project?.name, status: i.fields.status?.name, assignee: "me" },
        });
    }
    return items;
  },
  mock(_profile, { streams }) {
    if (!streams.includes("issues")) return { accountLabel: "acme.atlassian.net", items: [] };
    return {
      accountLabel: "acme.atlassian.net",
      items: [
        { externalId: "2", stream: "issues", kind: "issue", title: "OPS-418 Set up VPN access", body: "IT Ops · Done", url: "https://atlassian.net", occurredAt: hoursAgo(30), refs: { project: "IT Ops", status: "Done", assignee: "me" } },
        { externalId: "3", stream: "issues", kind: "issue", title: "OPS-420 Renew the Datadog contract", body: "IT Ops · Todo", url: "https://atlassian.net", occurredAt: hoursAgo(20), refs: { project: "IT Ops", status: "Todo", assignee: "Jordan", due: new Date(Date.now() + 20 * 864e5).toISOString().slice(0, 10) } },
        { externalId: "1", stream: "issues", kind: "issue", title: "OPS-412 Request laptop & access badges", body: "IT Ops · In progress", url: "https://atlassian.net", occurredAt: hoursAgo(8), refs: { project: "IT Ops", status: "In progress", assignee: "me" } },
      ],
    };
  },
};
