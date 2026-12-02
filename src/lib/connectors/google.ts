import type { ConnectorDefinition, ContextItemInput } from "./types";
import { api, hoursAgo, hoursAhead } from "./http";

type CalEvent = { id: string; summary?: string; description?: string; htmlLink?: string; start: { dateTime?: string; date?: string }; organizer?: { email?: string }; attendees?: { email?: string; displayName?: string }[] };
type DriveFile = { id: string; name: string; mimeType: string; webViewLink?: string; modifiedTime: string; lastModifyingUser?: { displayName?: string } };

export const google: ConnectorDefinition = {
  id: "google",
  name: "Google Workspace",
  category: "Docs & knowledge",
  description: "Your upcoming calendar and the Drive files you've touched recently.",
  brand: { color: "#1a73e8", monogram: "G" },
  envPrefix: "GOOGLE",
  docsUrl: "https://developers.google.com/identity/protocols/oauth2/web-server",
  oauth: {
    authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    tokenUrl: "https://oauth2.googleapis.com/token",
    scopes: [
      "openid",
      "email",
      "https://www.googleapis.com/auth/calendar.readonly",
      "https://www.googleapis.com/auth/drive.metadata.readonly",
    ],
    pkce: true,
    extraAuthorizeParams: { access_type: "offline", prompt: "consent", include_granted_scopes: "true" },
  },
  streams: [
    { id: "calendar", label: "Calendar (next 7 days)", description: "Meeting titles, times and descriptions", defaultEnabled: true, area: "calendar", defaultVisibility: "private" },
    { id: "drive", label: "Recent Drive files", description: "Names and links of docs you edited", defaultEnabled: true, area: "docs", defaultVisibility: "private" },
  ],
  async fetchAccountLabel(token) {
    const me = await api<{ email: string }>("https://openidconnect.googleapis.com/v1/userinfo", token);
    return me.email;
  },
  async fetchContext(token, { streams }) {
    const items: ContextItemInput[] = [];
    if (streams.includes("calendar")) {
      const qs = new URLSearchParams({
        timeMin: new Date().toISOString(),
        timeMax: hoursAhead(24 * 7),
        singleEvents: "true",
        orderBy: "startTime",
        maxResults: "50",
      });
      const { items: events = [] } = await api<{ items?: CalEvent[] }>(
        `https://www.googleapis.com/calendar/v3/calendars/primary/events?${qs}`,
        token
      );
      for (const e of events)
        items.push({
          externalId: `event:${e.id}`,
          stream: "calendar",
          kind: "event",
          title: e.summary || "(no title)",
          body: e.description?.slice(0, 500),
          url: e.htmlLink,
          author: e.organizer?.email,
          occurredAt: new Date(e.start.dateTime || e.start.date || Date.now()).toISOString(),
          refs: { emails: (e.attendees ?? []).map((a) => a.email).filter((x): x is string => !!x).slice(0, 30) },
        });
    }
    if (streams.includes("drive")) {
      const qs = new URLSearchParams({
        orderBy: "modifiedByMeTime desc",
        pageSize: "20",
        q: "trashed = false",
        fields: "files(id,name,mimeType,webViewLink,modifiedTime,lastModifyingUser(displayName))",
      });
      const { files = [] } = await api<{ files?: DriveFile[] }>(`https://www.googleapis.com/drive/v3/files?${qs}`, token);
      for (const f of files)
        items.push({
          externalId: `file:${f.id}`,
          stream: "drive",
          kind: f.mimeType.includes("document") ? "document" : "file",
          title: f.name,
          url: f.webViewLink,
          author: f.lastModifyingUser?.displayName,
          occurredAt: f.modifiedTime,
        });
    }
    return items;
  },
  mock(profile, { streams }) {
    const all: ContextItemInput[] = [
      { externalId: "event:1", stream: "calendar", kind: "event", title: "New joiner welcome session", body: "Intro to the company, tools and rituals.", occurredAt: hoursAhead(18), author: "people@acme.com" },
      { externalId: "event:2", stream: "calendar", kind: "event", title: `1:1 with your manager`, body: "First-week check-in", occurredAt: hoursAhead(26) },
      { externalId: "event:3", stream: "calendar", kind: "event", title: `${profile.team || "Team"} weekly planning`, occurredAt: hoursAhead(50) },
      { externalId: "event:4", stream: "calendar", kind: "event", title: "Northwind kickoff", body: "Scope the data migration and agree on a Q1 2027 launch date.", occurredAt: hoursAhead(30), refs: { project: "Ingest pipeline", emails: ["dana@northwind.com", "lee@northwind.com", profile.email] } },
      { externalId: "file:1", stream: "drive", kind: "document", title: "Engineering onboarding checklist", url: "https://docs.google.com", author: "Priya", occurredAt: hoursAgo(6) },
      { externalId: "file:2", stream: "drive", kind: "file", title: "Org chart 2026", url: "https://docs.google.com", author: "People team", occurredAt: hoursAgo(72) },
      { externalId: "file:3", stream: "drive", kind: "document", title: "Northwind migration plan", body: "Phased cut-over of Northwind's data to the ingest service, live in Q1 2027.", url: "https://docs.google.com", author: "Priya", occurredAt: hoursAgo(12), refs: { customer: "Northwind", project: "Ingest pipeline" } },
    ];
    return { accountLabel: profile.email, items: all.filter((i) => streams.includes(i.stream)) };
  },
};
