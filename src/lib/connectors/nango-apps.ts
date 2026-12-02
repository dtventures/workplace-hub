import { nangoFetch } from "../nango";
import type { ConnectorDefinition, ContextItemInput, MockProfile, StreamDefinition, SyncChange, SyncSpec } from "./types";

/**
 * Apps connected through Nango. Each one is a list of streams, a fetcher per stream that asks
 * the app only for what changed since the saved cursor, and sample data for demo mode.
 * Nango handles sign-in, token refresh and the API proxy.
 */

type Page = { changes: SyncChange[]; hasMore: boolean; nextState: unknown };
type Fetcher = (http: ReturnType<typeof nangoFetch>, connectionId: string, state: Record<string, unknown>, full: boolean) => Promise<Page>;

const hoursAgo = (h: number) => new Date(Date.now() - h * 36e5).toISOString();
const daysFromNow = (d: number) => new Date(Date.now() + d * 864e5).toISOString().slice(0, 10);
/** Where an incremental pull starts: the saved cursor, else 30 days back. */
const since = (state: Record<string, unknown>, full: boolean) => (!full && typeof state.since === "string" ? state.since : new Date(Date.now() - 30 * 864e5).toISOString());
const up = (item: ContextItemInput): SyncChange => ({ type: "upsert", item });
const latest = (items: { occurredAt: string }[], fallback: string) => items.reduce((m, i) => (i.occurredAt > m ? i.occurredAt : m), fallback);
const strip = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

function stream(id: string, label: string, description: string, area: string, defaultVisibility: StreamDefinition["defaultVisibility"] = "team", extra: Partial<StreamDefinition> = {}): StreamDefinition {
  return { id, label, description, area, defaultEnabled: true, defaultVisibility, ...extra };
}

function nangoApp(def: {
  id: string;
  integration: string;
  name: string;
  category: ConnectorDefinition["category"];
  description: string;
  brand: ConnectorDefinition["brand"];
  docsUrl: string;
  streams: StreamDefinition[];
  schedule?: SyncSpec["schedule"];
  push?: boolean;
  fetch: Record<string, Fetcher>;
  mock: (p: MockProfile) => ContextItemInput[];
}): ConnectorDefinition {
  const http = nangoFetch(def.integration);
  const sync: SyncSpec = {
    mode: "incremental",
    schedule: def.schedule ?? "15m",
    push: def.push,
    async execute(connectionId, { stream, state, full }) {
      const f = def.fetch[stream];
      if (!f) return { changes: [], hasMore: false, nextState: state };
      return f(http, connectionId, (state as Record<string, unknown>) ?? {}, full);
    },
  };
  return {
    id: def.id,
    name: def.name,
    category: def.category,
    description: def.description,
    brand: def.brand,
    envPrefix: "NANGO",
    docsUrl: def.docsUrl,
    nango: { integration: def.integration },
    // Sign-in goes through Nango Connect UI; this is never used for a Nango app.
    oauth: { authorizeUrl: "", tokenUrl: "", scopes: [] },
    streams: def.streams,
    sync,
    async fetchAccountLabel() {
      return def.name;
    },
    // Used only for a full refresh outside the sync engine: page through every stream once.
    async fetchContext(connectionId, { streams }) {
      const out: ContextItemInput[] = [];
      for (const s of streams) {
        let state: unknown = {};
        for (let i = 0; i < 10; i++) {
          const page = await sync.execute(connectionId, { stream: s, state, full: true });
          for (const c of page.changes) if (c.type === "upsert") out.push(c.item);
          state = page.nextState;
          if (!page.hasMore) break;
        }
      }
      return out;
    },
    mock(profile, { streams }) {
      return { accountLabel: profile.email, items: def.mock(profile).filter((i) => streams.includes(i.stream)) };
    },
  };
}

/* ───────────── Gmail ───────────── */

type GmailList = { messages?: { id: string }[]; nextPageToken?: string };
type GmailMsg = { id: string; threadId: string; snippet: string; internalDate: string; payload: { headers: { name: string; value: string }[] } };
const header = (m: GmailMsg, n: string) => m.payload.headers.find((h) => h.name.toLowerCase() === n.toLowerCase())?.value ?? "";
const emailsIn = (s: string) => s.match(/[\w.+-]+@[\w-]+\.[\w.-]+/g) ?? [];

export const gmail = nangoApp({
  id: "gmail",
  integration: process.env.NANGO_GMAIL_INTEGRATION || "google-mail",
  name: "Gmail",
  category: "Communication",
  description: "Email threads with customers and partners.",
  brand: { color: "#EA4335", monogram: "Gm" },
  docsUrl: "https://docs.nango.dev/integrations/all/google-mail",
  streams: [stream("mail", "Email", "Threads you send and receive (not drafts or spam)", "email", "private", { allowedVisibilities: ["private", "team"] })],
  fetch: {
    async mail(http, conn, state, full) {
      const after = Math.floor(new Date(since(state, full)).getTime() / 1000);
      const list = await http.get<GmailList>(conn, "/gmail/v1/users/me/messages", {
        q: `after:${after} -in:spam -in:drafts`,
        maxResults: 50,
        ...(state.pageToken ? { pageToken: String(state.pageToken) } : {}),
      });
      const items: ContextItemInput[] = [];
      for (const { id } of list.messages ?? []) {
        const m = await http.get<GmailMsg>(conn, `/gmail/v1/users/me/messages/${id}`, { format: "metadata" });
        const full = m;
        const from = header(full, "From");
        items.push({
          externalId: `msg:${m.id}`,
          stream: "mail",
          kind: "message",
          title: header(m, "Subject") || "(no subject)",
          body: m.snippet,
          url: `https://mail.google.com/mail/u/0/#all/${m.threadId}`,
          author: from.replace(/<.*>/, "").trim() || from,
          occurredAt: new Date(Number(m.internalDate)).toISOString(),
          refs: { emails: [...emailsIn(from), ...emailsIn(header(full, "To")), ...emailsIn(header(full, "Cc"))].slice(0, 30) },
        });
      }
      const more = Boolean(list.nextPageToken);
      return {
        changes: items.map(up),
        hasMore: more,
        nextState: more ? { ...state, pageToken: list.nextPageToken, pending: latest(items, String(state.pending ?? since(state, full))) } : { since: latest(items, String(state.pending ?? since(state, full))) },
      };
    },
  },
  mock: (p) => [
    { externalId: "msg:1", stream: "mail", kind: "message", title: "Re: Northwind data migration timeline", body: "Dana confirmed the cut-over window. They want a dry run the week before launch.", author: "Dana Ruiz", occurredAt: hoursAgo(3), refs: { emails: ["dana@northwind.com", p.email], customer: "Northwind" } },
    { externalId: "msg:2", stream: "mail", kind: "message", title: "Contoso renewal: pricing questions", body: "Contoso asked about volume tiers ahead of their Q1 2027 renewal.", author: "Sam Patel", occurredAt: hoursAgo(20), refs: { emails: ["sam@contoso.com"] } },
  ],
});

/* ───────────── Outlook (Microsoft 365 mail and calendar) ───────────── */

type Graph<T> = { value: T[]; "@odata.nextLink"?: string; "@odata.deltaLink"?: string };
type OMsg = { id: string; subject: string; bodyPreview: string; webLink: string; receivedDateTime: string; from?: { emailAddress: { name: string; address: string } }; toRecipients?: { emailAddress: { address: string } }[] };
type OEvent = { id: string; subject: string; bodyPreview: string; webLink: string; start: { dateTime: string }; organizer?: { emailAddress: { name: string; address: string } }; attendees?: { emailAddress: { address: string } }[]; "@removed"?: unknown };
const nextPath = (link?: string) => (link ? link.replace(/^https:\/\/graph\.microsoft\.com/, "") : undefined);

export const outlook = nangoApp({
  id: "outlook",
  integration: process.env.NANGO_OUTLOOK_INTEGRATION || "outlook",
  name: "Outlook",
  category: "Communication",
  description: "Microsoft 365 mail and calendar.",
  brand: { color: "#0078D4", monogram: "Ol" },
  docsUrl: "https://docs.nango.dev/integrations/all/outlook",
  push: true,
  streams: [
    stream("mail", "Email", "Messages in your inbox and sent items", "email", "private", { allowedVisibilities: ["private", "team"] }),
    stream("calendar", "Calendar", "Meetings you're invited to", "calendar", "team"),
  ],
  fetch: {
    async mail(http, conn, state, full) {
      const path = (state.next as string) ?? `/v1.0/me/messages?$top=50&$orderby=receivedDateTime asc&$filter=receivedDateTime ge ${since(state, full)}&$select=subject,bodyPreview,webLink,receivedDateTime,from,toRecipients`;
      const page = await http.get<Graph<OMsg>>(conn, path);
      const items = page.value.map(
        (m): ContextItemInput => ({
          externalId: `msg:${m.id}`,
          stream: "mail",
          kind: "message",
          title: m.subject || "(no subject)",
          body: m.bodyPreview,
          url: m.webLink,
          author: m.from?.emailAddress.name,
          occurredAt: m.receivedDateTime,
          refs: { emails: [m.from?.emailAddress.address, ...(m.toRecipients ?? []).map((r) => r.emailAddress.address)].filter((x): x is string => !!x) },
        })
      );
      const next = nextPath(page["@odata.nextLink"]);
      return { changes: items.map(up), hasMore: Boolean(next), nextState: next ? { ...state, next } : { since: latest(items, since(state, full)) } };
    },
    // Graph delta queries return only changed and removed events since the last delta link.
    async calendar(http, conn, state, full) {
      const start = new Date(Date.now() - 30 * 864e5).toISOString();
      const end = new Date(Date.now() + 60 * 864e5).toISOString();
      const path = (!full && (state.next as string)) || (!full && (state.delta as string)) || `/v1.0/me/calendarView/delta?startDateTime=${start}&endDateTime=${end}`;
      const page = await http.get<Graph<OEvent>>(conn, path);
      const changes = page.value.map((e): SyncChange =>
        e["@removed"]
          ? { type: "delete", externalId: `event:${e.id}` }
          : up({
              externalId: `event:${e.id}`,
              stream: "calendar",
              kind: "event",
              title: e.subject || "(no title)",
              body: e.bodyPreview,
              url: e.webLink,
              author: e.organizer?.emailAddress.name,
              occurredAt: new Date(e.start.dateTime + "Z").toISOString(),
              refs: { emails: (e.attendees ?? []).map((a) => a.emailAddress.address).slice(0, 30) },
            })
      );
      const next = nextPath(page["@odata.nextLink"]);
      return { changes, hasMore: Boolean(next), nextState: next ? { next } : { delta: nextPath(page["@odata.deltaLink"]) } };
    },
  },
  mock: (p) => [
    { externalId: "msg:1", stream: "mail", kind: "message", title: "Board deck: Q4 2026 numbers", body: "Final numbers for the Q4 2026 board deck are in the shared folder.", author: "Alex Kim", occurredAt: hoursAgo(5), refs: { emails: [p.email] } },
    { externalId: "event:1", stream: "calendar", kind: "event", title: "Q1 2027 planning offsite", body: "Agree the Q1 2027 plan: ingest pipeline launch, Northwind go-live, hiring.", author: "Alex Kim", occurredAt: new Date(Date.now() + 5 * 864e5).toISOString(), refs: { project: "Ingest pipeline", emails: [p.email] } },
  ],
});

/* ───────────── Microsoft Teams ───────────── */

type TChat = { id: string; topic: string | null; webUrl: string; lastMessagePreview?: { body: { content: string }; createdDateTime: string; from?: { user?: { displayName: string } } } };

export const teams = nangoApp({
  id: "teams",
  integration: process.env.NANGO_TEAMS_INTEGRATION || "microsoft-teams",
  name: "Microsoft Teams",
  category: "Communication",
  description: "Channels and chats in Teams.",
  brand: { color: "#5059C9", monogram: "Te" },
  docsUrl: "https://docs.nango.dev/integrations/all/microsoft-teams",
  streams: [stream("chats", "Chats", "The latest message in each chat you're in", "chat", "private", { allowedVisibilities: ["private", "team"] })],
  fetch: {
    async chats(http, conn, state) {
      const page = await http.get<Graph<TChat>>(conn, (state.next as string) ?? "/v1.0/me/chats?$expand=lastMessagePreview&$top=50");
      const cut = typeof state.since === "string" ? state.since : "";
      const items = page.value
        .filter((c) => c.lastMessagePreview && c.lastMessagePreview.createdDateTime > cut)
        .map(
          (c): ContextItemInput => ({
            externalId: `chat:${c.id}`,
            stream: "chats",
            kind: "message",
            title: c.topic || `Chat with ${c.lastMessagePreview!.from?.user?.displayName ?? "a teammate"}`,
            body: strip(c.lastMessagePreview!.body.content),
            url: c.webUrl,
            author: c.lastMessagePreview!.from?.user?.displayName,
            occurredAt: c.lastMessagePreview!.createdDateTime,
          })
        );
      const next = nextPath(page["@odata.nextLink"]);
      return { changes: items.map(up), hasMore: Boolean(next), nextState: next ? { ...state, next } : { since: latest(items, cut || new Date(0).toISOString()) } };
    },
  },
  mock: () => [{ externalId: "chat:1", stream: "chats", kind: "message", title: "Launch war room", body: "Ingest pipeline load test passed at 2x Northwind volume.", author: "Priya Shah", occurredAt: hoursAgo(2), refs: { project: "Ingest pipeline", customer: "Northwind" } }],
});

/* ───────────── Zoom ───────────── */

type ZRecs = { meetings: { uuid: string; topic: string; start_time: string; share_url: string; host_email?: string; recording_files?: { file_type: string; download_url: string }[] }[]; next_page_token?: string };

export const zoom = nangoApp({
  id: "zoom",
  integration: process.env.NANGO_ZOOM_INTEGRATION || "zoom",
  name: "Zoom",
  category: "Meetings",
  description: "Meeting recordings and transcripts.",
  brand: { color: "#0B5CFF", monogram: "Zm" },
  docsUrl: "https://docs.nango.dev/integrations/all/zoom",
  push: true,
  streams: [stream("recordings", "Recordings and transcripts", "Cloud recordings of meetings you hosted, with their transcripts", "meetings", "team")],
  fetch: {
    async recordings(http, conn, state, full) {
      const from = since(state, full).slice(0, 10);
      const page = await http.get<ZRecs>(conn, "/v2/users/me/recordings", { from, to: daysFromNow(1), page_size: 30, ...(state.page ? { next_page_token: String(state.page) } : {}) });
      const items: ContextItemInput[] = [];
      for (const m of page.meetings ?? []) {
        const vtt = m.recording_files?.find((f) => f.file_type === "TRANSCRIPT");
        let transcript = "";
        if (vtt) {
          const raw = await http.get<string>(conn, vtt.download_url.replace(/^https:\/\/[^/]+/, ""), undefined, new URL(vtt.download_url).origin).catch(() => "");
          transcript = String(raw).replace(/^WEBVTT\s*/, "").replace(/\d\d:\d\d:\d\d\.\d+ --> .*\n/g, "").replace(/^\d+\n/gm, "").trim();
        }
        items.push({
          externalId: `rec:${m.uuid}`,
          stream: "recordings",
          kind: "meeting",
          title: m.topic,
          body: transcript.slice(0, 60_000) || "Recording available. No transcript yet.",
          url: m.share_url,
          occurredAt: m.start_time,
          refs: { emails: m.host_email ? [m.host_email] : [] },
        });
      }
      const more = Boolean(page.next_page_token);
      return { changes: items.map(up), hasMore: more, nextState: more ? { ...state, page: page.next_page_token } : { since: latest(items, since(state, full)) } };
    },
  },
  mock: (p) => [
    {
      externalId: "rec:1",
      stream: "recordings",
      kind: "meeting",
      title: "Northwind kickoff",
      body: `Dana: We need the migration done before our Q1 2027 launch.\n${p.name}: We'll run a dry run the week before. Priya owns the backpressure work.\nLee: Send us the cut-over checklist by Friday.`,
      occurredAt: new Date(Date.now() + 30 * 36e5).toISOString(),
      refs: { project: "Ingest pipeline", customer: "Northwind", people: ["Priya"], emails: ["dana@northwind.com", "lee@northwind.com"] },
    },
  ],
});

/* ───────────── HubSpot ───────────── */

type HSearch = { results: { id: string; properties: Record<string, string | null>; updatedAt: string }[]; paging?: { next?: { after: string } } };

export const hubspot = nangoApp({
  id: "hubspot",
  integration: process.env.NANGO_HUBSPOT_INTEGRATION || "hubspot",
  name: "HubSpot",
  category: "Sales & CRM",
  description: "Companies, contacts and deals.",
  brand: { color: "#FF7A59", monogram: "Hs" },
  docsUrl: "https://docs.nango.dev/integrations/all/hubspot",
  schedule: "5m",
  push: true,
  streams: [stream("deals", "Deals", "Deals and their stage, amount and close date", "crm", "org"), stream("companies", "Companies", "Companies you sell to", "crm", "org")],
  fetch: {
    deals: (http, conn, state, full) => hubspotSearch(http, conn, state, full, "deals", ["dealname", "dealstage", "amount", "closedate", "hubspot_owner_id", "hs_lastmodifieddate"], (d) => ({
      externalId: `deal:${d.id}`,
      stream: "deals",
      kind: "record",
      title: d.properties.dealname ?? "Deal",
      body: [d.properties.dealstage && `Stage: ${d.properties.dealstage}`, d.properties.amount && `Amount: ${d.properties.amount}`, d.properties.closedate && `Close: ${d.properties.closedate.slice(0, 10)}`].filter(Boolean).join(" · "),
      url: `https://app.hubspot.com/contacts/_/deal/${d.id}`,
      occurredAt: d.updatedAt,
      refs: { status: d.properties.dealstage ?? undefined, due: d.properties.closedate?.slice(0, 10), customer: d.properties.dealname?.split(/[-–:]/)[0].trim() },
    })),
    companies: (http, conn, state, full) => hubspotSearch(http, conn, state, full, "companies", ["name", "domain", "industry", "hs_lastmodifieddate"], (c) => ({
      externalId: `company:${c.id}`,
      stream: "companies",
      kind: "record",
      title: c.properties.name ?? c.properties.domain ?? "Company",
      body: [c.properties.industry, c.properties.domain].filter(Boolean).join(" · "),
      url: `https://app.hubspot.com/contacts/_/company/${c.id}`,
      occurredAt: c.updatedAt,
      refs: { customer: c.properties.name ?? undefined },
    })),
  },
  mock: () => [
    { externalId: "deal:1", stream: "deals", kind: "record", title: "Northwind - Platform expansion", body: "Stage: contractsent · Amount: 180000 · Close: Q1 2027", occurredAt: hoursAgo(4), refs: { customer: "Northwind", status: "Contract sent" } },
    { externalId: "deal:2", stream: "deals", kind: "record", title: "Contoso - Renewal", body: "Stage: qualifiedtobuy · Amount: 64000", occurredAt: hoursAgo(30), refs: { customer: "Contoso", status: "Qualified" } },
    { externalId: "company:1", stream: "companies", kind: "record", title: "Northwind", body: "Logistics · northwind.com", occurredAt: hoursAgo(50), refs: { customer: "Northwind" } },
  ],
});

/** HubSpot CRM search, sorted by last modified, so the cursor is just the newest timestamp seen. */
async function hubspotSearch(
  http: ReturnType<typeof nangoFetch>,
  conn: string,
  state: Record<string, unknown>,
  full: boolean,
  object: string,
  properties: string[],
  map: (r: HSearch["results"][number]) => ContextItemInput
): Promise<Page> {
  const from = since(state, full);
  const res = await http.post<HSearch>(conn, `/crm/v3/objects/${object}/search`, {
    filterGroups: [{ filters: [{ propertyName: "hs_lastmodifieddate", operator: "GTE", value: String(new Date(from).getTime()) }] }],
    sorts: [{ propertyName: "hs_lastmodifieddate", direction: "ASCENDING" }],
    properties,
    limit: 100,
    ...(state.after ? { after: state.after } : {}),
  });
  const items = res.results.map(map);
  const after = res.paging?.next?.after;
  return { changes: items.map(up), hasMore: Boolean(after), nextState: after ? { ...state, after, since: from } : { since: latest(items, from) } };
}

/* ───────────── Salesforce ───────────── */

type SfQuery = { records: { Id: string; Name: string; StageName: string; Amount: number | null; CloseDate: string; LastModifiedDate: string; Account?: { Name: string } | null }[]; nextRecordsUrl?: string };

export const salesforce = nangoApp({
  id: "salesforce",
  integration: process.env.NANGO_SALESFORCE_INTEGRATION || "salesforce",
  name: "Salesforce",
  category: "Sales & CRM",
  description: "Accounts, opportunities and activity.",
  brand: { color: "#00A1E0", monogram: "Sf" },
  docsUrl: "https://docs.nango.dev/integrations/all/salesforce",
  schedule: "5m",
  push: true,
  streams: [stream("opportunities", "Opportunities", "Open and recently closed opportunities", "crm", "org")],
  fetch: {
    async opportunities(http, conn, state, full) {
      const from = since(state, full);
      const soql = `SELECT Id, Name, StageName, Amount, CloseDate, LastModifiedDate, Account.Name FROM Opportunity WHERE LastModifiedDate > ${from.replace(/\.\d+Z$/, "Z")} ORDER BY LastModifiedDate ASC LIMIT 200`;
      const res = await http.get<SfQuery>(conn, (state.next as string) ?? "/services/data/v60.0/query", state.next ? undefined : { q: soql });
      const items = res.records.map(
        (o): ContextItemInput => ({
          externalId: `opp:${o.Id}`,
          stream: "opportunities",
          kind: "record",
          title: o.Name,
          body: [`Stage: ${o.StageName}`, o.Amount != null && `Amount: ${o.Amount}`, `Close: ${o.CloseDate}`].filter(Boolean).join(" · "),
          occurredAt: o.LastModifiedDate,
          refs: { customer: o.Account?.Name, status: o.StageName, due: o.CloseDate },
        })
      );
      return { changes: items.map(up), hasMore: Boolean(res.nextRecordsUrl), nextState: res.nextRecordsUrl ? { ...state, next: res.nextRecordsUrl } : { since: latest(items, from) } };
    },
  },
  mock: () => [{ externalId: "opp:1", stream: "opportunities", kind: "record", title: "Northwind expansion", body: "Stage: Negotiation · Amount: 180000 · Close: Q1 2027", occurredAt: hoursAgo(6), refs: { customer: "Northwind", status: "Negotiation" } }],
});

/* ───────────── Zendesk ───────────── */

type ZdTickets = { tickets: { id: number; subject: string; description: string; status: string; updated_at: string; url: string; via?: unknown; organization_id?: number | null; tags?: string[] }[]; after_cursor?: string; end_of_stream: boolean };

export const zendesk = nangoApp({
  id: "zendesk",
  integration: process.env.NANGO_ZENDESK_INTEGRATION || "zendesk",
  name: "Zendesk",
  category: "Support",
  description: "Support tickets and customer conversations.",
  brand: { color: "#03363D", monogram: "Zd" },
  docsUrl: "https://docs.nango.dev/integrations/all/zendesk",
  schedule: "5m",
  push: true,
  streams: [stream("tickets", "Tickets", "Tickets and their status", "support", "team")],
  fetch: {
    // Zendesk's incremental export is built for exactly this: a cursor that only moves forward.
    async tickets(http, conn, state, full) {
      const params: Record<string, string | number> = !full && state.cursor ? { cursor: String(state.cursor) } : { start_time: Math.floor(new Date(since({}, true)).getTime() / 1000) };
      const res = await http.get<ZdTickets>(conn, "/api/v2/incremental/tickets/cursor.json", params);
      const changes = res.tickets.map((t): SyncChange =>
        t.status === "deleted"
          ? { type: "delete", externalId: `ticket:${t.id}` }
          : up({
              externalId: `ticket:${t.id}`,
              stream: "tickets",
              kind: "issue",
              title: `#${t.id} ${t.subject}`,
              body: t.description?.slice(0, 4000),
              url: t.url.replace("/api/v2/tickets/", "/agent/tickets/").replace(/\.json$/, ""),
              occurredAt: t.updated_at,
              refs: { status: t.status },
            })
      );
      return { changes, hasMore: !res.end_of_stream, nextState: { cursor: res.after_cursor ?? state.cursor } };
    },
  },
  mock: () => [
    { externalId: "ticket:1", stream: "tickets", kind: "issue", title: "#4812 Northwind: duplicate events after re-sync", body: "Customer sees duplicate rows after the nightly re-sync. Started after the ingest pipeline change.", occurredAt: hoursAgo(1), refs: { status: "open", customer: "Northwind", project: "Ingest pipeline" } },
    { externalId: "ticket:2", stream: "tickets", kind: "issue", title: "#4790 Contoso: SSO login loop", body: "Users bounce back to the login page.", occurredAt: hoursAgo(26), refs: { status: "pending", customer: "Contoso" } },
  ],
});

/* ───────────── Intercom ───────────── */

type IcSearch = { conversations: { id: string; title: string | null; updated_at: number; state: string; source?: { body?: string; author?: { name?: string; email?: string } } }[]; pages?: { next?: { starting_after: string } } };

export const intercom = nangoApp({
  id: "intercom",
  integration: process.env.NANGO_INTERCOM_INTEGRATION || "intercom",
  name: "Intercom",
  category: "Support",
  description: "Conversations and help center articles.",
  brand: { color: "#1F8DED", monogram: "Ic" },
  docsUrl: "https://docs.nango.dev/integrations/all/intercom",
  push: true,
  streams: [stream("conversations", "Conversations", "Customer conversations and their state", "support", "team")],
  fetch: {
    async conversations(http, conn, state, full) {
      const from = since(state, full);
      const res = await http.post<IcSearch>(conn, "/conversations/search", {
        query: { field: "updated_at", operator: ">", value: Math.floor(new Date(from).getTime() / 1000) },
        sort: { field: "updated_at", order: "ascending" },
        pagination: { per_page: 50, ...(state.after ? { starting_after: state.after } : {}) },
      });
      const items = res.conversations.map(
        (c): ContextItemInput => ({
          externalId: `conv:${c.id}`,
          stream: "conversations",
          kind: "message",
          title: c.title || strip(c.source?.body ?? "").slice(0, 80) || "Conversation",
          body: strip(c.source?.body ?? "").slice(0, 4000),
          author: c.source?.author?.name,
          url: `https://app.intercom.com/a/inbox/_/inbox/conversation/${c.id}`,
          occurredAt: new Date(c.updated_at * 1000).toISOString(),
          refs: { status: c.state, emails: c.source?.author?.email ? [c.source.author.email] : [] },
        })
      );
      const after = res.pages?.next?.starting_after;
      return { changes: items.map(up), hasMore: Boolean(after), nextState: after ? { ...state, after, since: from } : { since: latest(items, from) } };
    },
  },
  mock: () => [{ externalId: "conv:1", stream: "conversations", kind: "message", title: "How do I export my data?", body: "Asked by a Northwind admin ahead of the migration.", author: "Lee Wong", occurredAt: hoursAgo(9), refs: { customer: "Northwind", emails: ["lee@northwind.com"] } }],
});

/* ───────────── Confluence ───────────── */

type CfSearch = { results: { content: { id: string; title: string; _links: { webui: string }; body?: { storage?: { value: string } }; version?: { when: string; by?: { displayName: string } } } }[]; _links: { next?: string; base?: string } };

export const confluence = nangoApp({
  id: "confluence",
  integration: process.env.NANGO_CONFLUENCE_INTEGRATION || "confluence",
  name: "Confluence",
  category: "Docs & knowledge",
  description: "Spaces and pages.",
  brand: { color: "#1868DB", monogram: "Cf" },
  docsUrl: "https://docs.nango.dev/integrations/all/confluence",
  streams: [stream("pages", "Pages", "Pages in spaces you can read", "docs", "team")],
  fetch: {
    async pages(http, conn, state, full) {
      const from = since(state, full);
      const d = new Date(from);
      const cql = `type=page AND lastmodified >= "${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, "0")}/${String(d.getUTCDate()).padStart(2, "0")} ${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}" order by lastmodified asc`;
      const res = await http.get<CfSearch>(conn, (state.next as string) ?? "/wiki/rest/api/search", state.next ? undefined : { cql, limit: 50, expand: "content.body.storage,content.version" });
      const items = res.results.map(
        ({ content: c }): ContextItemInput => ({
          externalId: `page:${c.id}`,
          stream: "pages",
          kind: "document",
          title: c.title,
          body: strip(c.body?.storage?.value ?? "").slice(0, 20_000),
          url: (res._links.base ?? "") + c._links.webui,
          author: c.version?.by?.displayName,
          occurredAt: c.version?.when ?? new Date().toISOString(),
        })
      );
      return { changes: items.map(up), hasMore: Boolean(res._links.next), nextState: res._links.next ? { ...state, next: res._links.next } : { since: latest(items, from) } };
    },
  },
  mock: () => [{ externalId: "page:1", stream: "pages", kind: "document", title: "Ingest pipeline: architecture", body: "How events flow from the edge to the warehouse. Owner: Priya. Target: GA in Q1 2027.", author: "Priya Shah", occurredAt: hoursAgo(40), refs: { project: "Ingest pipeline" } }],
});

/* ───────────── Dropbox ───────────── */

type DbxList = { entries: { ".tag": "file" | "folder" | "deleted"; id?: string; name: string; path_display?: string; path_lower?: string; server_modified?: string }[]; cursor: string; has_more: boolean };

export const dropbox = nangoApp({
  id: "dropbox",
  integration: process.env.NANGO_DROPBOX_INTEGRATION || "dropbox",
  name: "Dropbox",
  category: "Storage",
  description: "Files and folders.",
  brand: { color: "#0061FF", monogram: "Db" },
  docsUrl: "https://docs.nango.dev/integrations/all/dropbox",
  push: true,
  streams: [stream("files", "Files", "File names and folders (not file contents)", "files", "team")],
  fetch: {
    // Dropbox cursors are a true change feed: every later call returns only adds, edits and deletes.
    async files(http, conn, state, full) {
      const res =
        !full && state.cursor
          ? await http.post<DbxList>(conn, "/2/files/list_folder/continue", { cursor: state.cursor })
          : await http.post<DbxList>(conn, "/2/files/list_folder", { path: "", recursive: true, limit: 500 });
      const changes = res.entries
        .filter((e) => e[".tag"] !== "folder")
        .map((e): SyncChange =>
          e[".tag"] === "deleted"
            ? { type: "delete", externalId: `path:${e.path_lower}` }
            : up({
                externalId: `path:${e.path_lower}`,
                stream: "files",
                kind: "file",
                title: e.name,
                body: e.path_display,
                url: `https://www.dropbox.com/home${encodeURI(e.path_display ?? "")}`,
                occurredAt: e.server_modified ?? new Date().toISOString(),
              })
        );
      return { changes, hasMore: res.has_more, nextState: { cursor: res.cursor } };
    },
  },
  mock: () => [{ externalId: "path:/contracts/northwind msa.pdf", stream: "files", kind: "file", title: "Northwind MSA.pdf", body: "/Contracts/Northwind MSA.pdf", occurredAt: hoursAgo(80), refs: { customer: "Northwind" } }],
});

/* ───────────── Asana ───────────── */

type AsTasks = { data: { gid: string; name: string; notes: string; completed: boolean; due_on: string | null; modified_at: string; permalink_url: string; assignee?: { name: string } | null; projects?: { name: string }[] }[]; next_page?: { offset: string } | null };

export const asana = nangoApp({
  id: "asana",
  integration: process.env.NANGO_ASANA_INTEGRATION || "asana",
  name: "Asana",
  category: "Planning",
  description: "Projects and tasks.",
  brand: { color: "#F06A6A", monogram: "As" },
  docsUrl: "https://docs.nango.dev/integrations/all/asana",
  push: true,
  streams: [stream("tasks", "Tasks", "Tasks assigned to you, with project and due date", "tasks", "team")],
  fetch: {
    async tasks(http, conn, state, full) {
      let ws = state.workspace as string | undefined;
      if (!ws) ws = (await http.get<{ data: { gid: string }[] }>(conn, "/api/1.0/workspaces")).data[0]?.gid;
      if (!ws) return { changes: [], hasMore: false, nextState: state };
      const from = since(state, full);
      const res = await http.get<AsTasks>(conn, "/api/1.0/tasks", {
        assignee: "me",
        workspace: ws,
        modified_since: from,
        limit: 100,
        opt_fields: "name,notes,completed,due_on,modified_at,permalink_url,assignee.name,projects.name",
        ...(state.offset ? { offset: String(state.offset) } : {}),
      });
      const items = res.data.map(
        (t): ContextItemInput => ({
          externalId: `task:${t.gid}`,
          stream: "tasks",
          kind: "issue",
          title: t.name,
          body: t.notes?.slice(0, 4000),
          url: t.permalink_url,
          occurredAt: t.modified_at,
          refs: { project: t.projects?.[0]?.name, status: t.completed ? "Done" : "Open", due: t.due_on ?? undefined, assignee: "me" },
        })
      );
      const offset = res.next_page?.offset;
      return { changes: items.map(up), hasMore: Boolean(offset), nextState: offset ? { ...state, workspace: ws, offset, since: from } : { workspace: ws, since: latest(items, from) } };
    },
  },
  mock: () => [{ externalId: "task:1", stream: "tasks", kind: "issue", title: "Draft Q1 2027 launch announcement", body: "For the ingest pipeline GA.", occurredAt: hoursAgo(10), refs: { project: "Launch", status: "Open", assignee: "me", due: daysFromNow(9) } }],
});

/* ───────────── Stripe ───────────── */

type StEvents = { data: { id: string; type: string; created: number; data: { object: { id: string; name?: string | null; email?: string | null; status?: string; customer?: string; amount_paid?: number; currency?: string } } }[]; has_more: boolean };

export const stripe = nangoApp({
  id: "stripe",
  integration: process.env.NANGO_STRIPE_INTEGRATION || "stripe",
  name: "Stripe",
  category: "Finance",
  description: "Customers, subscriptions and revenue.",
  brand: { color: "#635BFF", monogram: "St" },
  docsUrl: "https://docs.nango.dev/integrations/all/stripe",
  push: true,
  streams: [stream("billing", "Billing events", "New customers, subscription changes and paid invoices", "billing", "team")],
  fetch: {
    // Stripe's events feed is ordered and complete for 30 days, so it doubles as the change log.
    async billing(http, conn, state, full) {
      const from = Math.floor(new Date(since(state, full)).getTime() / 1000);
      const res = await http.get<StEvents>(conn, "/v1/events", {
        "created[gt]": from,
        limit: 100,
        ...(state.after ? { starting_after: String(state.after) } : {}),
      });
      const wanted = /^(customer\.(created|updated)|customer\.subscription\.(created|updated|deleted)|invoice\.paid)$/;
      const items = res.data
        .filter((e) => wanted.test(e.type))
        .map((e): ContextItemInput => {
          const o = e.data.object;
          const title = e.type.startsWith("customer.subscription")
            ? `Subscription ${o.status ?? e.type.split(".").pop()}`
            : e.type === "invoice.paid"
              ? `Invoice paid: ${((o.amount_paid ?? 0) / 100).toFixed(2)} ${(o.currency ?? "").toUpperCase()}`
              : `Customer: ${o.name ?? o.email ?? o.id}`;
          return { externalId: `${e.type.split(".")[0]}:${o.id}`, stream: "billing", kind: "record", title, body: e.type, occurredAt: new Date(e.created * 1000).toISOString(), refs: { customer: o.name ?? undefined, emails: o.email ? [o.email] : [] } };
        });
      const last = res.data.at(-1)?.id;
      return { changes: items.map(up), hasMore: res.has_more, nextState: res.has_more ? { ...state, after: last } : { since: latest(items, since(state, full)) } };
    },
  },
  mock: () => [{ externalId: "invoice:1", stream: "billing", kind: "record", title: "Invoice paid: 15000.00 USD", body: "invoice.paid · Northwind", occurredAt: hoursAgo(14), refs: { customer: "Northwind" } }],
});

export const nangoApps: ConnectorDefinition[] = [gmail, outlook, teams, zoom, hubspot, salesforce, zendesk, intercom, confluence, dropbox, asana, stripe];
