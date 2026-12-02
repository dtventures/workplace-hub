import type { ConnectorDefinition, ContextItemInput } from "./types";
import { api, hoursAgo } from "./http";

type Channel = { id: string; name: string; is_member: boolean; topic?: { value: string }; purpose?: { value: string }; updated?: number };
type Msg = { ts: string; text: string; user?: string };

async function slack<T>(method: string, token: string, params: Record<string, string> = {}): Promise<T> {
  const qs = new URLSearchParams(params).toString();
  const data = await api<T & { ok: boolean; error?: string }>(`https://slack.com/api/${method}?${qs}`, token);
  if (!data.ok) throw new Error(`slack ${method}: ${data.error}`);
  return data;
}

export const slackConnector: ConnectorDefinition = {
  id: "slack",
  name: "Slack",
  category: "Communication",
  description: "Channels you belong to and recent conversation in them.",
  brand: { color: "#4A154B", monogram: "Sl" },
  envPrefix: "SLACK",
  docsUrl: "https://api.slack.com/authentication/oauth-v2",
  oauth: {
    authorizeUrl: "https://slack.com/oauth/v2/authorize",
    tokenUrl: "https://slack.com/api/oauth.v2.access",
    // User-token scopes: we read as the employee, not as a bot.
    scopeParam: "user_scope",
    scopes: ["channels:read", "channels:history", "groups:read", "users:read"],
    scopeSeparator: ",",
    parseToken: (json) => {
      const user = json.authed_user as { access_token?: string; scope?: string; refresh_token?: string; expires_in?: number } | undefined;
      const team = json.team as { name?: string } | undefined;
      if (!json.ok || !user?.access_token) throw new Error(`slack oauth: ${String(json.error ?? "no user token")}`);
      return {
        accessToken: user.access_token,
        refreshToken: user.refresh_token,
        expiresAt: user.expires_in ? new Date(Date.now() + user.expires_in * 1000).toISOString() : undefined,
        scopes: user.scope,
        accountLabel: team?.name,
      };
    },
  },
  streams: [
    { id: "channels", label: "Channel membership", description: "Which channels you're in and what they're for", defaultEnabled: true, area: "conversations", defaultVisibility: "team" },
    { id: "messages", label: "Recent channel messages", description: "Last messages from your most active channels", defaultEnabled: true, area: "conversations", defaultVisibility: "team" },
    {
      id: "dms",
      label: "Direct messages",
      description: "Your 1:1 and group DMs. Off unless you turn it on, and never shared beyond you",
      defaultEnabled: false,
      area: "conversations",
      defaultVisibility: "private",
      allowedVisibilities: ["private"],
      scopes: ["im:read", "im:history", "mpim:read", "mpim:history"],
    },
  ],
  async fetchAccountLabel(token) {
    const me = await slack<{ user: string; team: string }>("auth.test", token);
    return `${me.user} · ${me.team}`;
  },
  async fetchContext(token, { streams }) {
    const items: ContextItemInput[] = [];
    const { channels } = await slack<{ channels: Channel[] }>("conversations.list", token, {
      types: "public_channel,private_channel",
      exclude_archived: "true",
      limit: "200",
    });
    const mine = channels.filter((c) => c.is_member);
    if (streams.includes("channels"))
      for (const c of mine)
        items.push({
          externalId: `channel:${c.id}`,
          stream: "channels",
          kind: "channel",
          title: `#${c.name}`,
          body: c.purpose?.value || c.topic?.value || undefined,
          occurredAt: new Date((c.updated ?? Date.now() / 1000) * (c.updated && c.updated > 1e12 ? 1 : 1000)).toISOString(),
        });
    if (streams.includes("messages"))
      for (const c of mine.slice(0, 5)) {
        const { messages } = await slack<{ messages: Msg[] }>("conversations.history", token, { channel: c.id, limit: "15" });
        for (const m of messages)
          items.push({
            externalId: `msg:${c.id}:${m.ts}`,
            stream: "messages",
            kind: "message",
            title: `#${c.name}`,
            body: m.text.slice(0, 500),
            author: m.user,
            occurredAt: new Date(Number(m.ts) * 1000).toISOString(),
          });
      }
    if (streams.includes("dms")) {
      const { channels: dms } = await slack<{ channels: (Channel & { user?: string })[] }>("conversations.list", token, {
        types: "im,mpim",
        limit: "50",
      });
      for (const c of dms.slice(0, 5)) {
        const { messages } = await slack<{ messages: Msg[] }>("conversations.history", token, { channel: c.id, limit: "15" });
        for (const m of messages)
          items.push({
            externalId: `dm:${c.id}:${m.ts}`,
            stream: "dms",
            kind: "message",
            title: c.user ? `DM with ${c.user}` : `Group DM ${c.name ?? c.id}`,
            body: m.text.slice(0, 500),
            author: m.user,
            occurredAt: new Date(Number(m.ts) * 1000).toISOString(),
          });
      }
    }
    return items;
  },
  mock(profile, { streams }) {
    const team = (profile.team || "platform").toLowerCase().replace(/\s+/g, "-");
    const all: ContextItemInput[] = [
      { externalId: "channel:C1", stream: "channels", kind: "channel", title: `#team-${team}`, body: "Day-to-day coordination for the team", occurredAt: hoursAgo(2), refs: { team: profile.team || "platform" } },
      { externalId: "channel:C2", stream: "channels", kind: "channel", title: "#announcements", body: "Company-wide news", occurredAt: hoursAgo(30) },
      { externalId: "msg:C1:1", stream: "messages", kind: "message", title: `#team-${team}`, body: `Welcome ${profile.name.split(" ")[0]}! Your onboarding buddy is Maya.`, author: "Priya", occurredAt: hoursAgo(0.5) },
      { externalId: "msg:C1:2", stream: "messages", kind: "message", title: `#team-${team}`, body: "Standup moved to 10:15 tomorrow because of the all-hands.", author: "Jordan", occurredAt: hoursAgo(4) },
      { externalId: "msg:C1:3", stream: "messages", kind: "message", title: `#team-${team}`, body: "Northwind wants the migration dry run before their launch. Can the ingest pipeline handle 2x volume?", author: "Priya", occurredAt: hoursAgo(3) },
      { externalId: "msg:C1:4", stream: "messages", kind: "message", title: `#team-${team}`, body: "Heads up: deploys now go through `make ship` instead of `make deploy`. The old target is gone.", author: "Jordan", occurredAt: hoursAgo(5) },
      { externalId: "dm:D1:1", stream: "dms", kind: "message", title: "DM with Maya", body: "Happy to pair on your first PR tomorrow. 2pm work?", author: "Maya", occurredAt: hoursAgo(1) },
      { externalId: "msg:C2:1", stream: "messages", kind: "message", title: "#announcements", body: "Q1 planning docs are due Friday. Template is in Notion.", author: "Ops", occurredAt: hoursAgo(28) },
    ];
    return { accountLabel: `${profile.name} · Acme`, items: all.filter((i) => streams.includes(i.stream)) };
  },
};
