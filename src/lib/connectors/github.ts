import type { ConnectorDefinition, ContextItemInput } from "./types";
import { api, hoursAgo } from "./http";

type Repo = { id: number; full_name: string; description: string | null; html_url: string; pushed_at: string };
type Issue = {
  id: number;
  title: string;
  html_url: string;
  updated_at: string;
  body: string | null;
  user: { login: string };
  pull_request?: unknown;
  repository?: { full_name: string };
};

export const github: ConnectorDefinition = {
  id: "github",
  name: "GitHub",
  category: "Engineering",
  description: "Repositories you work in, plus the issues and pull requests assigned to you.",
  brand: { color: "#24292f", monogram: "GH" },
  envPrefix: "GITHUB",
  docsUrl: "https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/creating-an-oauth-app",
  oauth: {
    authorizeUrl: "https://github.com/login/oauth/authorize",
    tokenUrl: "https://github.com/login/oauth/access_token",
    scopes: ["read:user", "repo"],
    scopeSeparator: " ",
  },
  streams: [
    { id: "repos", label: "Active repositories", description: "Repos you pushed to recently", defaultEnabled: true, area: "code", defaultVisibility: "team" },
    { id: "work", label: "Issues & pull requests", description: "Open items assigned to you", defaultEnabled: true, area: "work", defaultVisibility: "private" },
  ],
  async fetchAccountLabel(token) {
    const me = await api<{ login: string }>("https://api.github.com/user", token);
    return `@${me.login}`;
  },
  async fetchContext(token, { streams }) {
    const items: ContextItemInput[] = [];
    if (streams.includes("repos")) {
      const repos = await api<Repo[]>("https://api.github.com/user/repos?sort=pushed&per_page=10", token);
      for (const r of repos)
        items.push({
          externalId: `repo:${r.id}`,
          stream: "repos",
          kind: "repo",
          title: r.full_name,
          body: r.description ?? undefined,
          url: r.html_url,
          occurredAt: r.pushed_at,
          refs: { project: r.full_name },
        });
    }
    if (streams.includes("work")) {
      const issues = await api<Issue[]>("https://api.github.com/issues?filter=assigned&state=open&per_page=25", token);
      for (const i of issues)
        items.push({
          externalId: `issue:${i.id}`,
          stream: "work",
          kind: i.pull_request ? "pull_request" : "issue",
          title: i.title,
          body: [i.repository?.full_name, i.body?.slice(0, 280)].filter(Boolean).join(" · ") || undefined,
          url: i.html_url,
          author: i.user.login,
          occurredAt: i.updated_at,
          refs: { project: i.repository?.full_name, status: i.pull_request ? "In review" : "Open", assignee: "me" },
        });
    }
    return items;
  },
  mock(profile, { streams }) {
    const handle = profile.email.split("@")[0];
    const team = (profile.team || "platform").toLowerCase().replace(/\s+/g, "-");
    const all: ContextItemInput[] = [
      { externalId: "repo:1", stream: "repos", kind: "repo", title: `acme/${team}-service`, body: "Core service for the team. Go, Postgres.", url: "https://github.com", occurredAt: hoursAgo(3), refs: { project: `acme/${team}-service` } },
      { externalId: "repo:2", stream: "repos", kind: "repo", title: "acme/web", body: "Customer-facing Next.js app", url: "https://github.com", occurredAt: hoursAgo(20), refs: { project: "acme/web" } },
      { externalId: "pr:41", stream: "work", kind: "pull_request", title: "Add retry budget to the ingest worker", body: `acme/${team}-service · Review requested`, url: "https://github.com", author: "mchen", occurredAt: hoursAgo(1), refs: { project: `acme/${team}-service`, status: "In review", assignee: "me", people: ["mchen"] } },
      { externalId: "issue:88", stream: "work", kind: "issue", title: "Onboarding: get local env running", body: "acme/web · Starter issue for new joiners", url: "https://github.com", author: "lead", occurredAt: hoursAgo(26), refs: { project: "acme/web", status: "Open", assignee: "me" } },
    ];
    return { accountLabel: `@${handle}`, items: all.filter((i) => streams.includes(i.stream)) };
  },
};
