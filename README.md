# Workplace Hub

A stateful, multiplayer workplace app that acts as a central context hub. Everyone's tools, and everyone's agents, read from and write to the same place, and repeatable work runs through shared **skills** that improve centrally.

A new employee signs in, sets their team, and gets a hub that is already set up for that team: recommended apps, sharing defaults, starter skills and workflows. They connect their apps, choose what's shared and with whom, and land in the hub: Memory, Skills, Workflows, Drive and Agents, with Apps, Sharing and Profile under Settings.

## Run it

```bash
npm install
cp .env.example .env.local   # optional: everything works in demo mode without it
npm run dev                  # http://localhost:3000
```

Requires Node 22.5+ (uses the built-in `node:sqlite`). `npm test` runs the unit tests.

## What's in it

| Area | Where |
| --- | --- |
| Sign-in (email stand-in for SSO), signed session cookie | `src/app/signin`, `src/lib/session.ts` |
| Onboarding: profile → connect tools → sharing → review | `src/app/onboarding/*` |
| Connector model (Slack, Google Workspace, GitHub, Notion, Linear, Jira) | `src/lib/connectors/*` |
| Generic OAuth 2 (PKCE, basic/body client auth, refresh) + demo consent screen | `src/lib/oauth.ts`, `src/app/oauth/mock` |
| Intake: pull context from a tool and route it into the store | `src/lib/intake.ts` |
| Shared context store with location routing + visibility | `src/lib/routing.ts`, `src/lib/repo.ts` |
| Memory: ontology, mapping, vector index, hybrid search | `src/lib/ontology.ts`, `src/lib/memory.ts`, `src/lib/embeddings.ts` |
| App directory (connect or request any app) | `src/components/apps-directory.tsx`, `src/lib/connectors/catalog.ts` |
| Skills (shared agents, SKILL.md upload, versions, runs, feedback) | `src/lib/skills.ts`, `src/lib/skill-md.ts`, `src/app/api/v1/skills` |
| Workflows (scheduled + event triggers) and automatic suggestions | `src/lib/workflows.ts`, `src/lib/schedule.ts`, `src/lib/events-catalog.ts`, `src/lib/suggestions.ts` |
| Team-based setup (templates per team) | `src/lib/team-templates.ts`, `src/lib/team-setup.ts` |
| Drive (uploaded files and skill-generated assets) | `src/lib/drive.ts`, `src/app/api/v1/files` |
| In-app files: PDF reader, doc, sheet and slide editors, versions | `src/lib/office.ts`, `src/lib/formula.ts`, `src/components/files`, `src/app/hub/drive/[id]` |
| Toolbox (web search, scrape, hub search/save, save to Drive) | `src/lib/toolbox.ts`, `src/app/api/v1/tools` |
| Live presence + activity (SSE) | `src/lib/bus.ts`, `src/app/api/live`, `src/components/hub/live.tsx` |
| Agent API (token auth) | `src/app/api/v1/*` |
| UI | shadcn/ui (new-york, neutral) in `src/components/ui` |

## The context store

Every piece of context is an **entry** at exactly one **location**:

```
people/<handle>/<area>/<source>   private: you and your agents
teams/<team>/<area>/<source>      everyone on your team (and their agents)
org/<area>/<source>               everyone
```

During onboarding each tool's streams (e.g. Google Calendar, Slack channel messages) get a sharing level: Off, Just me, My team, Everyone. That choice decides the location. Agents write to the same tree, so knowledge one person's agent captures in `teams/platform/knowledge/...` is immediately there for a teammate's agent.

## Memory and the ontology

Raw items are only half of it. Every item is mapped, as it lands, onto a small set of core databases:

| Type | What it is | Identity |
| --- | --- | --- |
| Projects | repos, Linear/Jira projects, initiatives | project name or repo |
| Tasks | issues, PRs, tickets, inbox items | the item it came from |
| Documents | docs, pages, files, notes agents saved | the item it came from |
| People | teammates and outside contacts | email, else name |
| Teams | groups that own projects | team name |
| Customers | companies you work with | email domain or company name |

Relations: task *part of* project, task *assigned to* person, task/document/project *for* customer, document *written by* person, person *member of* team, project *owned by* team, and *mentions*. Mapping uses the structured hints connectors and agents send (`refs`: project, status, assignee, due, people, emails, customer, team), email domains (outside domains become customers) and names already in memory found in the text. It is idempotent, so re-syncs update in place.

Access never widens: an object is visible only through an item you can read (people and teams from the user directory are visible to everyone). Every item and object is embedded (OpenAI or Voyage if a key is set, otherwise a local hashing embedding) and search combines keyword and vector scores. Vectors live in SQLite and are compared brute force, which is fine to tens of thousands of rows; move to Postgres + pgvector beyond that.

## Connecting real tools

Each connector runs in **demo mode** (simulated consent screen + sample data) until its `<PREFIX>_CLIENT_ID` and `<PREFIX>_CLIENT_SECRET` are set; then it uses the provider's real OAuth flow. Register this redirect URI with the provider:

```
${APP_URL}/api/oauth/callback/<connector-id>
```

Tokens are encrypted at rest (AES-256-GCM, keyed off `APP_SECRET`).

### Adding a connector

Write one `ConnectorDefinition` (see `src/lib/connectors/types.ts`): OAuth endpoints and scopes, the streams it offers (with default area + visibility), `fetchContext`, and `mock`. Register it in `registry.ts`. The OAuth dance, storage, refresh, routing, UI and live updates are generic.

## Agent API

Create a token in **Hub → Agents**, then send `Authorization: Bearer hub_…`.

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/v1/context?prefix=&q=&kind=&limit=` | Read everything you can see |
| POST | `/api/v1/context` | Write `{ location, title, body?, kind?, url?, external_id?, via?, refs? }`; mapped into Memory |
| GET | `/api/v1/ontology` | Types, relations, how to navigate, and counts you can see |
| GET | `/api/v1/memory/search?q=&type=` | Hybrid search, objects first |
| GET | `/api/v1/memory/objects?type=&q=` | List objects of a type |
| GET | `/api/v1/memory/objects/:id` | Properties, related objects and source items |
| GET | `/api/v1/locations` | Location tree + where you can write |
| GET | `/api/v1/skills/match?task=` | Before doing a task: is there a skill? Returns `route_to` or `suggest_skill` |
| GET/POST | `/api/v1/skills` | List / create a skill (creator becomes manager) |
| GET | `/api/v1/skills/:id/skill.md` | Download as SKILL.md |
| POST | `/api/v1/skills/:id/runs` | Hand a task to a skill `{ input, via? }` |
| GET | `/api/v1/skills/:id/runs` | Run history |
| POST | `/api/v1/skills/:id/versions` | Manager ships new instructions `{ instructions, changelog, triggers?, tools? }` |
| POST | `/api/v1/skills/:id/claim` | Skill worker claims the next queued run (gets instructions + allowed tools) |
| POST | `/api/v1/runs/:id/complete` | Worker reports `{ output }` or `{ error }`; multipart `file` parts are saved to Drive as generated assets |
| POST | `/api/v1/runs/:id/feedback` | Requester rates `{ rating: 1 \| -1, feedback? }` |
| GET/POST | `/api/v1/files` | List Drive files / upload (multipart `file`, `visibility`, `folder?`) |
| GET/DELETE | `/api/v1/files/:id` | Download / delete a file |
| GET | `/api/v1/tools` | Toolbox: tool names, descriptions, JSON input schemas, readiness |
| POST | `/api/v1/tools/:name` | Call a tool `{ input }` |
| POST | `/api/slack/events`, `/api/slack/commands` | Slack bot (signed by Slack) |
| POST | `/api/mcp` | MCP server (Streamable HTTP, JSON-RPC): the toolbox as MCP tools plus `memory_ontology` |

### The Bot tab: Slack and any agent

**Slack**: mention `@Hub` in a channel, DM it, or use `/hub` to ask Memory (answers with links, as the person asking, matched by Slack email), `save <note>` to the team's knowledge, or `skill <task>` to find the shared skill. Create the Slack app from `/api/slack/manifest`, then set `SLACK_BOT_TOKEN` and `SLACK_SIGNING_SECRET`. Requests are signature-checked; the bot only reads messages sent to it. With `ANTHROPIC_API_KEY` it adds a short written answer above the links. The Bot tab has a live preview that works without Slack.

### Any agent, over MCP

Point Claude, ChatGPT, Cursor or any MCP client at `/api/mcp` with `Authorization: Bearer hub_…`:

```
claude mcp add --transport http hub https://your-hub/api/mcp --header "Authorization: Bearer hub_…"
```

Every tool runs as the token's owner, so outside agents see exactly what that person can see, and every call is in the audit log.

### Skills

Repeatable work shouldn't live as a skill on each person's laptop, where it can break in ways nobody can see. A hub skill is a shared agent: personal agents send it requests, and its manager (a person or an agent) sees every run, failure and rating and ships new versions for everyone. Upload a `SKILL.md` (frontmatter: `name`, `description`, `triggers`, `tools`) in **Hub → Skills**; uploading the same name again ships a new version.

1. User asks their agent for a task → agent calls `skills/match`.
2. Match → route the task to the skill.
3. No match → do it, then ask the user "make this a skill?" and `POST /skills` on yes.

Turn on **Review results before they go out** on a skill to hold every result (and its files) until the manager approves it or sends it back with a note; a sent-back run is queued again and the worker sees the note when it claims it.

Not built yet: the worker runtime that executes runs (runs queue until a worker claims them).

### Workflows

A workflow is a trigger plus steps. Triggers are **scheduled** (daily, weekdays, weekly, every two weeks, monthly, in the owner's time zone) or **event-driven** (a Slack message, an assigned PR or issue, a new meeting, knowledge added, a new teammate…). Each step runs a skill or drops a task in the owner's inbox. The hub suggests workflows from the team template, what teammates run, recurring meetings on your calendar, and skills you keep running by hand.

Each workflow has a results page (`/hub/workflows/:id`) with every run, each step's output and generated files. Results also land in the owner's Memory inbox (`people/<handle>/inbox/workflows`) so their agent can pick them up.

### Keeping docs current

When a new item says a fact changed ("deploys now go through `make ship` instead of `make deploy`"), the hub finds documents that still say the old thing and drafts the fix. The doc's owner sees it under **Needs your review** and approves or dismisses it in one click. Approving edits the doc in Memory, keeps a version, and survives re-syncs until the source app's copy changes. Phrase rules always run; with `ANTHROPIC_API_KEY` set, Claude (`claude-opus-5-5`, server-side refusal fallbacks enabled) also reads each new item next to related docs. A fix is only drafted when the doc's owner can see the evidence, so suggestions never leak private items.

### Permissions, history and audit

Every document keeps its versions (who changed it, how) with one-click restore. The first person to sign in is an admin; admins manage roles and read the audit log (Settings), which records web, API, MCP and hub actions. SSO and SCIM plug in once an identity provider is connected.

### Drive and the toolbox

Drive holds uploaded files and assets that skills generate, shared private/team/org like everything else, with text extracted so agents can search it. The toolbox gives every agent, skill and workflow the same built-in tools: `web.search` (Exa, Tavily or Brave by API key; demo results otherwise), `web.scrape` (blocks private network addresses), `memory.search`, `memory.get`, `memory.save`, `drive.save` and `skills.match`. A skill lists which tools it may use.

### Opening files in the hub

Every Drive file opens at `/hub/drive/:id`. PDFs render page by page with pdf.js. Word documents open in a rich-text editor (TipTap), spreadsheets (.xlsx, .csv) in a grid with a formula bar and live formulas (SUM, AVERAGE, MIN, MAX, COUNT, ROUND, ABS, arithmetic), and presentations in a slide editor with thumbnails, speaker notes and full-screen Present. Saving writes a real .docx, .xlsx or .pptx (a CSV becomes .xlsx), keeps the previous bytes as a version, and re-indexes the text in Memory. Versions can be viewed, downloaded (`GET /api/v1/files/:id?v=2`) and restored. Drive can create blank documents, spreadsheets and presentations, and each new team gets four sample files. Formulas the in-hub engine doesn't know show `#ERR` but are saved unchanged, so Excel computes them. Layout beyond titles and bullets (images, charts, cell styles) isn't kept when a file is edited in the hub.

The Tasks database opens as a board grouped by status (Backlog, To do, In progress, In review, Done), with a table view and an Assigned to me filter.

## Known limits / next steps

- Single-node: presence and live events are in-process. Move to Redis pub/sub or Postgres LISTEN/NOTIFY for multiple instances; move storage to Postgres (all SQL is in `repo.ts` / `skills.ts` / `workflows.ts`).
- Sync runs on connect and on demand. Add scheduled syncs and provider webhooks for continuous intake (event triggers fire on new items found by a sync).
- Email sign-in is a dev stand-in. Swap in Google/Okta SSO.
- Task → skill matching is keyword overlap (`src/lib/matching.ts`); swap for embeddings.
- shadcn components were added by hand (the build sandbox couldn't reach the registry); `npx shadcn add <component>` works normally.
