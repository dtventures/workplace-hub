import { hoursAgo, hoursAhead } from "./http";
import type { ContextItemInput, MockProfile } from "./types";

/**
 * Extra demo data, layered on top of each app's own sample items, so a new hub feels like a
 * real company from day one: several customers (Northwind, Contoso, Globex, Initech, Fabrikam,
 * Umbrella), projects that span tools, people who show up in more than one app, meetings with
 * transcripts, and Q4 2026 / Q1 2027 plans to navigate. External ids start with "x:" so they
 * never collide with an app's own sample items.
 */

type Item = Omit<ContextItemInput, "externalId"> & { id: string };
const T = (p: MockProfile) => (p.team || "platform").toLowerCase().replace(/\s+/g, "-");
const KEY = (p: MockProfile) => (p.team || "ENG").slice(0, 3).toUpperCase();

const MORE: Record<string, (p: MockProfile) => Item[]> = {
  slack: (p) => [
    { id: "ch:eng", stream: "channels", kind: "channel", title: "#eng-incidents", body: "Live incidents and follow-ups", occurredAt: hoursAgo(6) },
    { id: "ch:nw", stream: "channels", kind: "channel", title: "#cust-northwind", body: "Shared channel with Northwind's data team", occurredAt: hoursAgo(3), refs: { customer: "Northwind" } },
    { id: "ch:launch", stream: "channels", kind: "channel", title: "#launch-ingest-ga", body: "Ingest pipeline GA in Q1 2027", occurredAt: hoursAgo(8), refs: { project: "Ingest pipeline" } },
    { id: "m:1", stream: "messages", kind: "message", title: "#cust-northwind", body: "Dana: sample export is uploaded to the shared Dropbox. 40M rows, same schema as prod.", author: "Dana", occurredAt: hoursAgo(2), refs: { customer: "Northwind", people: ["Dana"] } },
    { id: "m:2", stream: "messages", kind: "message", title: "#eng-incidents", body: "SEV2 resolved: ingest lag hit 14 min at 09:40, backpressure kicked in, no data loss. Postmortem Thursday.", author: "Jordan", occurredAt: hoursAgo(7), refs: { project: "Ingest pipeline" } },
    { id: "m:3", stream: "messages", kind: "message", title: "#launch-ingest-ga", body: "GA checklist is in Notion. Owners please fill in your rows by Friday so we can lock the Q1 2027 date.", author: "Priya", occurredAt: hoursAgo(9), refs: { project: "Ingest pipeline" } },
    { id: "m:4", stream: "messages", kind: "message", title: `#team-${T(p)}`, body: "Contoso asked for SAML by their renewal. Ben is mocking the settings page; Maya owns the backend.", author: "Alex", occurredAt: hoursAgo(12), refs: { customer: "Contoso", project: "SSO", people: ["Ben", "Maya"] } },
    { id: "m:5", stream: "messages", kind: "message", title: "#announcements", body: "Welcome Morgan Diaz, our new Head of People! Morgan will run Q1 2027 performance reviews.", author: "Alex Kim", occurredAt: hoursAgo(40), refs: { people: ["Morgan Diaz"] } },
    { id: "m:6", stream: "messages", kind: "message", title: "#launch-ingest-ga", body: "Load test at 2x passed: p99 380 ms, zero dropped events. Moving on to 3x next week.", author: "Maya", occurredAt: hoursAgo(20), refs: { project: "Ingest pipeline" } },
    { id: "m:7", stream: "messages", kind: "message", title: `#team-${T(p)}`, body: "Globex trial ends on the 15th. They're blocked on the CSV importer, can someone look today?", author: "Sam", occurredAt: hoursAgo(5), refs: { customer: "Globex" } },
    { id: "dm:2", stream: "dms", kind: "message", title: "DM with Priya", body: "Can you take the Northwind dry run prep? I'll pair with you on Thursday.", author: "Priya", occurredAt: hoursAgo(3) },
  ],
  google: (p) => [
    { id: "ev:1", stream: "calendar", kind: "event", title: "Contoso renewal review", body: "Pricing, SSO timeline and Q1 2027 renewal terms.", occurredAt: hoursAhead(28), refs: { customer: "Contoso", emails: ["sam.patel@contoso.com"] } },
    { id: "ev:2", stream: "calendar", kind: "event", title: "Ingest pipeline GA go/no-go", body: "Decide the Q1 2027 GA date.", occurredAt: hoursAhead(72), refs: { project: "Ingest pipeline", people: ["Priya", "Maya", "Jordan"] } },
    { id: "ev:3", stream: "calendar", kind: "event", title: "Globex trial check-in", body: "Unblock the CSV importer before the trial ends.", occurredAt: hoursAhead(6), refs: { customer: "Globex", emails: ["ria@globex.com"] } },
    { id: "ev:4", stream: "calendar", kind: "event", title: "Design crit: onboarding revamp", body: "Ben presents the new connect-apps flow.", occurredAt: hoursAhead(46), refs: { project: "Onboarding revamp", people: ["Ben"] } },
    { id: "ev:5", stream: "calendar", kind: "event", title: "All-hands: Q4 2026 results", body: "Alex shares Q4 2026 results and the Q1 2027 plan.", occurredAt: hoursAhead(96), author: "Alex Kim" },
    { id: "dr:1", stream: "drive", kind: "document", title: "Q1 2027 company plan", body: "Three goals: ingest pipeline GA, Northwind and Contoso live, SSO for enterprise. Hiring: 4 engineers, 1 designer.", author: "Alex Kim", occurredAt: hoursAgo(48) },
    { id: "dr:2", stream: "drive", kind: "document", title: "Contoso SSO requirements", body: "SAML 2.0 with Okta, SCIM for provisioning, enforced by Q1 2027.", author: "Maya", occurredAt: hoursAgo(14), refs: { customer: "Contoso", project: "SSO" } },
    { id: "dr:3", stream: "drive", kind: "file", title: "Q4 2026 board deck", body: "Revenue, burn, Q4 2026 highlights.", author: "Alex Kim", occurredAt: hoursAgo(90) },
    { id: "dr:4", stream: "drive", kind: "document", title: `${p.team || "Team"} hiring plan`, body: "Two backend engineers in Q1 2027, one in Q2.", author: "Priya", occurredAt: hoursAgo(60) },
  ],
  github: (p) => [
    { id: "repo:mobile", stream: "repos", kind: "repo", title: "acme/mobile", body: "React Native app. Beta in Q1 2027.", url: "https://github.com", occurredAt: hoursAgo(15), refs: { project: "acme/mobile" } },
    { id: "pr:52", stream: "work", kind: "pull_request", title: "Backpressure: shed load above 3x", body: `acme/${T(p)}-service · Changes requested`, url: "https://github.com", author: "priya", occurredAt: hoursAgo(4), refs: { project: "Ingest pipeline", status: "In review", assignee: "me" } },
    { id: "pr:53", stream: "work", kind: "pull_request", title: "SAML login behind a flag", body: "acme/web · Draft", url: "https://github.com", author: "maya", occurredAt: hoursAgo(10), refs: { project: "SSO", status: "In progress", assignee: "Maya", customer: "Contoso" } },
    { id: "issue:97", stream: "work", kind: "issue", title: "CSV importer fails on quoted newlines", body: "acme/web · Reported by Globex", url: "https://github.com", author: "sam", occurredAt: hoursAgo(5), refs: { project: "acme/web", status: "Todo", assignee: "me", customer: "Globex", due: hoursAhead(30) } },
    { id: "pr:49", stream: "work", kind: "pull_request", title: "Dedupe events on re-sync", body: `acme/${T(p)}-service · Merged`, url: "https://github.com", author: "jordan", occurredAt: hoursAgo(30), refs: { project: "Ingest pipeline", status: "Merged", assignee: "Jordan", customer: "Northwind" } },
  ],
  notion: () => [
    { id: "pg:ga", stream: "pages", kind: "document", title: "Ingest pipeline GA checklist", body: "- [x] Load test at 2x\n- [ ] Load test at 3x\n- [ ] Runbook reviewed\n- [ ] Status page ready\nTarget: Q1 2027", url: "https://notion.so", occurredAt: hoursAgo(9), refs: { project: "Ingest pipeline" } },
    { id: "pg:contoso", stream: "pages", kind: "document", title: "Contoso account plan", body: "Champion: Sam Patel (IT Director). Renewal in Q1 2027. Needs SSO and audit logs.", url: "https://notion.so", occurredAt: hoursAgo(20), refs: { customer: "Contoso" } },
    { id: "pg:globex", stream: "pages", kind: "document", title: "Globex trial notes", body: "Evaluating against an in-house tool. Blocker: CSV importer. Decision by the 15th.", url: "https://notion.so", occurredAt: hoursAgo(18), refs: { customer: "Globex" } },
    { id: "pg:onb", stream: "pages", kind: "document", title: "Onboarding revamp: research", body: "Five interviews. New joiners want their apps connected in under five minutes and plain words for sharing.", url: "https://notion.so", occurredAt: hoursAgo(70), refs: { project: "Onboarding revamp" } },
    { id: "pg:oncall", stream: "pages", kind: "document", title: "On-call guide", body: "Rotation is weekly, handoff Mondays at 10:00. Page the secondary after 15 minutes.", url: "https://notion.so", occurredAt: hoursAgo(120) },
    { id: "pg:q4", stream: "pages", kind: "document", title: "Q4 2026 retro", body: "What went well: shipped retry budgets, onboarding portal. What didn't: SSO slipped to Q1 2027.", url: "https://notion.so", occurredAt: hoursAgo(100) },
  ],
  linear: (p) => [
    { id: "iss:140", stream: "issues", kind: "issue", title: `${KEY(p)}-140 Load test at 3x Northwind volume`, body: "Ingest pipeline · Todo", occurredAt: hoursAgo(6), refs: { project: "Ingest pipeline", status: "Todo", assignee: "Maya", customer: "Northwind", due: hoursAhead(120) } },
    { id: "iss:141", stream: "issues", kind: "issue", title: `${KEY(p)}-141 Status page for the GA`, body: "Ingest pipeline · Backlog", occurredAt: hoursAgo(11), refs: { project: "Ingest pipeline", status: "Backlog", assignee: "Jordan" } },
    { id: "iss:150", stream: "issues", kind: "issue", title: `${KEY(p)}-150 SAML settings page`, body: "SSO · In progress", occurredAt: hoursAgo(8), refs: { project: "SSO", status: "In progress", assignee: "Ben", customer: "Contoso" } },
    { id: "iss:151", stream: "issues", kind: "issue", title: `${KEY(p)}-151 SCIM provisioning endpoint`, body: "SSO · Todo", occurredAt: hoursAgo(9), refs: { project: "SSO", status: "Todo", assignee: "Maya", customer: "Contoso", due: hoursAhead(200) } },
    { id: "iss:160", stream: "issues", kind: "issue", title: `${KEY(p)}-160 Fix CSV importer for quoted newlines`, body: "Web app · In review", occurredAt: hoursAgo(3), refs: { project: "acme/web", status: "In review", assignee: "me", customer: "Globex", due: hoursAhead(20) } },
    { id: "iss:170", stream: "issues", kind: "issue", title: `${KEY(p)}-170 Connect-apps step in under 5 minutes`, body: "Onboarding revamp · In progress", occurredAt: hoursAgo(14), refs: { project: "Onboarding revamp", status: "In progress", assignee: "Ben" } },
    { id: "iss:171", stream: "issues", kind: "issue", title: `${KEY(p)}-171 Plain-language sharing explanations`, body: "Onboarding revamp · Done", occurredAt: hoursAgo(50), refs: { project: "Onboarding revamp", status: "Done", assignee: "me" } },
    { id: "iss:180", stream: "issues", kind: "issue", title: `${KEY(p)}-180 Offline mode for the mobile beta`, body: "Mobile app · Backlog", occurredAt: hoursAgo(80), refs: { project: "acme/mobile", status: "Backlog" } },
  ],
  jira: () => [
    { id: "ops:425", stream: "issues", kind: "issue", title: "OPS-425 Okta app for Contoso SSO testing", body: "IT Ops · Todo", occurredAt: hoursAgo(12), refs: { project: "IT Ops", status: "Todo", assignee: "Morgan Diaz", customer: "Contoso" } },
    { id: "ops:431", stream: "issues", kind: "issue", title: "OPS-431 Laptops for Q1 2027 hires", body: "IT Ops · In progress", occurredAt: hoursAgo(30), refs: { project: "IT Ops", status: "In progress", assignee: "Jordan" } },
    { id: "ops:433", stream: "issues", kind: "issue", title: "OPS-433 Rotate production database credentials", body: "IT Ops · Todo", occurredAt: hoursAgo(4), refs: { project: "Security", status: "Todo", assignee: "me", due: hoursAhead(48) } },
  ],
  gmail: () => [
    { id: "g:1", stream: "mail", kind: "message", title: "Globex: trial extension?", body: "Ria asked for one more week if the CSV fix lands by Friday.", author: "Ria Gomez", occurredAt: hoursAgo(4), refs: { customer: "Globex", emails: ["ria@globex.com"] } },
    { id: "g:2", stream: "mail", kind: "message", title: "Initech intro: data platform", body: "Warm intro from our investor. Initech moves 2B events a month and wants a pilot in Q1 2027.", author: "Chris Ng", occurredAt: hoursAgo(22), refs: { customer: "Initech", emails: ["chris@initech.com"] } },
    { id: "g:3", stream: "mail", kind: "message", title: "Fabrikam security questionnaire", body: "120 questions, due next Wednesday. Most answers are in the security policy.", author: "Pat Lee", occurredAt: hoursAgo(35), refs: { customer: "Fabrikam", emails: ["pat@fabrikam.com"] } },
  ],
  outlook: () => [
    { id: "o:1", stream: "mail", kind: "message", title: "Umbrella: renewal paperwork", body: "Signed order form attached. Starts January 1.", author: "Kim Ito", occurredAt: hoursAgo(16), refs: { customer: "Umbrella", emails: ["kim@umbrella.com"] } },
    { id: "o:2", stream: "calendar", kind: "event", title: "Initech pilot scoping", body: "Volumes, regions and success criteria for the Q1 2027 pilot.", occurredAt: hoursAhead(54), refs: { customer: "Initech", emails: ["chris@initech.com"] } },
  ],
  teams: () => [
    { id: "t:1", stream: "chats", kind: "message", title: "Contoso shared channel", body: "Sam: our Okta admin can test SAML any day next week.", author: "Sam Patel", occurredAt: hoursAgo(10), refs: { customer: "Contoso", project: "SSO" } },
    { id: "t:2", stream: "chats", kind: "message", title: "Fabrikam onboarding", body: "Pat: we'd like a walkthrough of audit logs before signing.", author: "Pat Lee", occurredAt: hoursAgo(26), refs: { customer: "Fabrikam" } },
  ],
  zoom: () => [
    {
      id: "z:1",
      stream: "recordings",
      kind: "meeting",
      title: "Contoso SSO kickoff",
      body: "Notes\n- SAML with Okta first, SCIM after.\n- Must be live before the Q1 2027 renewal.\n\nTranscript\nSam: Our auditors need SSO enforced for every user.\nMaya: We can have SAML behind a flag in three weeks.\nBen: I'll share the settings page design on Friday.\n\nAction items\n- Maya: SAML behind a flag\n- Ben: settings page design\n- Sam: Okta test tenant",
      author: "Maya",
      occurredAt: hoursAgo(40),
      refs: { customer: "Contoso", project: "SSO", people: ["Maya", "Ben"], emails: ["sam.patel@contoso.com"] },
    },
    {
      id: "z:2",
      stream: "recordings",
      kind: "meeting",
      title: "Ingest pipeline weekly",
      body: "Notes\n- 2x load test passed, 3x next.\n- Status page owner: Jordan.\n\nTranscript\nPriya: We're on track for a Q1 2027 GA if 3x holds.\nJordan: I'll have the status page up next week.\n\nAction items\n- Maya: 3x load test\n- Jordan: status page",
      author: "Priya",
      occurredAt: hoursAgo(28),
      refs: { project: "Ingest pipeline", people: ["Priya", "Jordan", "Maya"] },
    },
  ],
  hubspot: () => [
    { id: "d:3", stream: "deals", kind: "record", title: "Globex - Trial to annual", body: "Stage: decisionmakerboughtin · Amount: 42000 · Close: this month", occurredAt: hoursAgo(8), refs: { customer: "Globex", status: "decisionmakerboughtin" } },
    { id: "d:4", stream: "deals", kind: "record", title: "Initech - Q1 2027 pilot", body: "Stage: appointmentscheduled · Amount: 250000", occurredAt: hoursAgo(20), refs: { customer: "Initech", status: "appointmentscheduled" } },
    { id: "c:2", stream: "companies", kind: "record", title: "Contoso", body: "Manufacturing · contoso.com · 4,200 employees", occurredAt: hoursAgo(60), refs: { customer: "Contoso" } },
    { id: "c:3", stream: "companies", kind: "record", title: "Globex", body: "Retail · globex.com · 900 employees", occurredAt: hoursAgo(60), refs: { customer: "Globex" } },
  ],
  salesforce: () => [
    { id: "op:2", stream: "opportunities", kind: "record", title: "Fabrikam enterprise", body: "Stage: Proposal · Amount: 310000 · Close: Q1 2027", occurredAt: hoursAgo(18), refs: { customer: "Fabrikam" } },
    { id: "op:3", stream: "opportunities", kind: "record", title: "Umbrella renewal", body: "Stage: Closed Won · Amount: 96000", occurredAt: hoursAgo(16), refs: { customer: "Umbrella" } },
  ],
  zendesk: () => [
    { id: "tk:1", stream: "tickets", kind: "issue", title: "#4830 Globex: CSV import fails on quoted newlines", body: "Customer can't import their product catalog.", occurredAt: hoursAgo(5), refs: { customer: "Globex", status: "open", project: "acme/web" } },
    { id: "tk:2", stream: "tickets", kind: "issue", title: "#4826 Umbrella: invoice shows the wrong address", body: "Billing contact moved offices.", occurredAt: hoursAgo(30), refs: { customer: "Umbrella", status: "solved" } },
  ],
  intercom: () => [
    { id: "cv:2", stream: "conversations", kind: "message", title: "Can we see audit logs per user?", body: "Asked by Fabrikam's security lead during the trial.", author: "Pat Lee", occurredAt: hoursAgo(12), refs: { customer: "Fabrikam" } },
  ],
  confluence: () => [
    { id: "cf:2", stream: "pages", kind: "document", title: "Incident 2026-11-30: ingest lag", body: "Lag peaked at 14 min. Backpressure shed load as designed. Follow-up: alert at 5 min instead of 10.", author: "Jordan", occurredAt: hoursAgo(7), refs: { project: "Ingest pipeline" } },
    { id: "cf:3", stream: "pages", kind: "document", title: "Security policy: SSO for enterprise customers", body: "Enterprise plans require SAML and SCIM from Q1 2027.", author: "Morgan Diaz", occurredAt: hoursAgo(90), refs: { project: "SSO" } },
  ],
  dropbox: () => [
    { id: "db:2", stream: "files", kind: "file", title: "Northwind sample export.zip", body: "/Customers/Northwind/sample export.zip", occurredAt: hoursAgo(2), refs: { customer: "Northwind", project: "Ingest pipeline" } },
    { id: "db:3", stream: "files", kind: "file", title: "Contoso order form (signed).pdf", body: "/Contracts/Contoso order form.pdf", occurredAt: hoursAgo(200), refs: { customer: "Contoso" } },
  ],
  asana: () => [
    { id: "as:2", stream: "tasks", kind: "issue", title: "Customer story: Northwind", body: "Marketing · Backlog", occurredAt: hoursAgo(40), refs: { project: "Ingest pipeline launch", status: "Backlog", customer: "Northwind" } },
    { id: "as:3", stream: "tasks", kind: "issue", title: "Webinar: what's new in Q1 2027", body: "Marketing · Todo", occurredAt: hoursAgo(24), refs: { project: "Ingest pipeline launch", status: "Todo", assignee: "me" } },
  ],
  stripe: () => [
    { id: "st:2", stream: "billing", kind: "record", title: "Umbrella subscription renewed", body: "Annual plan · $96,000", occurredAt: hoursAgo(15), refs: { customer: "Umbrella" } },
    { id: "st:3", stream: "billing", kind: "record", title: "Globex trial converting", body: "Payment method added", occurredAt: hoursAgo(3), refs: { customer: "Globex" } },
  ],
};

export function moreMockItems(connectorId: string, profile: MockProfile, streams: string[]): ContextItemInput[] {
  return (MORE[connectorId]?.(profile) ?? [])
    .filter((i) => streams.includes(i.stream))
    .map(({ id, ...i }) => ({ ...i, externalId: `x:${id}` }));
}
