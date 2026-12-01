# Workplace Hub

A stateful, multiplayer workplace app that acts as a central context hub. Everyone's tools, and everyone's agents, read from and write to the same place, and repeatable work runs through shared **factories** that improve centrally.

This first slice is the **onboarding portal**: a new employee signs in, sets their team, connects their work tools, chooses what's shared and with whom, and lands in the hub.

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
| Factories (shared agents, versions, runs, feedback) | `src/lib/factories.ts`, `src/app/api/v1/factories` |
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
| POST | `/api/v1/context` | Write `{ location, title, body?, kind?, url?, external_id?, via? }` |
| GET | `/api/v1/locations` | Location tree + where you can write |
| GET | `/api/v1/factories/match?task=` | Before doing a task: is there a factory? Returns `route_to` or `suggest_factory` |
| GET/POST | `/api/v1/factories` | List / create a factory (creator becomes manager) |
| POST | `/api/v1/factories/:id/runs` | Hand a task to a factory `{ input, via? }` |
| GET | `/api/v1/factories/:id/runs` | Run history |
| POST | `/api/v1/factories/:id/versions` | Manager ships new instructions `{ instructions, changelog, triggers? }` |
| POST | `/api/v1/factories/:id/claim` | Factory worker claims the next queued run |
| POST | `/api/v1/runs/:id/complete` | Worker reports `{ output }` or `{ error }` |
| POST | `/api/v1/runs/:id/feedback` | Requester rates `{ rating: 1 \| -1, feedback? }` |

### Factories

Repeatable work shouldn't live as a skill on each person's laptop, where it can break in ways nobody can see. A factory is a shared agent: personal agents send it requests, and its manager (a person or an agent) sees every run, failure and rating and ships new versions for everyone. The intended agent loop:

1. User asks their agent for a task → agent calls `factories/match`.
2. Match → route the task to the factory.
3. No match → do it, then ask the user "make this a factory?" and `POST /factories` on yes.

Not built yet: the factory worker runtime that actually executes runs (runs queue until a worker claims them), and the in-agent "make this a factory?" prompt, which lives in the agent client.

## Known limits / next steps

- Single-node: presence and live events are in-process. Move to Redis pub/sub or Postgres LISTEN/NOTIFY for multiple instances; move storage to Postgres (all SQL is in `repo.ts` / `factories.ts`).
- Sync runs on connect and on demand. Add a scheduler and provider webhooks for continuous intake.
- Email sign-in is a dev stand-in. Swap in Google/Okta SSO.
- Task → factory matching is keyword overlap (`src/lib/matching.ts`); swap for embeddings.
- shadcn components were added by hand (the build sandbox couldn't reach the registry); `npx shadcn add <component>` works normally.
