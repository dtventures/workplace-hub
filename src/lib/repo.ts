import "server-only";
import { randomUUID, createHash } from "node:crypto";
import { db } from "./db";
import { env } from "./env";
import { decrypt, encrypt, randomToken } from "./crypto";
import { publish, type HubEvent } from "./bus";
import { slugify } from "./routing";
import type { StreamSetting, TokenSet, Visibility } from "./connectors/types";

/* ───────────── users ───────────── */

export interface User {
  id: string;
  email: string;
  handle: string;
  name: string;
  role: string | null;
  team: string | null;
  onboarded_at: string | null;
  timezone: string | null;
  /** 'admin' can manage members and read the audit log. The first person to sign in is admin. */
  access: "admin" | "member";
  created_at: string;
}

export const isAdmin = (u: Pick<User, "access">) => u.access === "admin";

/** Team slug used for routing; everyone without a team lands in "general". */
export const teamOf = (u: Pick<User, "team">) => slugify(u.team);

/**
 * Every group a person belongs to: their home team plus any teamspace they were added to.
 * Access follows membership, so adding someone to a group shares everything in it at once.
 */
export function teamsOf(u: Pick<User, "id" | "team">): string[] {
  const extra = db.prepare("SELECT team FROM team_members WHERE user_id = ?").all(u.id) as { team: string }[];
  return [...new Set([teamOf(u), ...extra.map((r) => r.team)])];
}
/** SQL for "this row's team is one of the viewer's groups"; bind JSON.stringify(teamsOf(viewer)). */
export const IN_MY_TEAMS = (col: string) => `${col} IN (SELECT value FROM json_each(?))`;

export function getUser(id: string): User | undefined {
  return db.prepare("SELECT * FROM users WHERE id = ?").get(id) as User | undefined;
}

export function upsertUserByEmail(email: string, name: string): User {
  const existing = db.prepare("SELECT * FROM users WHERE email = ?").get(email) as User | undefined;
  if (existing) return existing;
  let handle = slugify(email.split("@")[0], "user");
  for (let n = 2; db.prepare("SELECT 1 FROM users WHERE handle = ?").get(handle); n++)
    handle = `${slugify(email.split("@")[0], "user")}-${n}`;
  const id = randomUUID();
  const first = !db.prepare("SELECT 1 FROM users WHERE access = 'admin'").get();
  db.prepare("INSERT INTO users (id, email, handle, name, access) VALUES (?, ?, ?, ?, ?)").run(id, email, handle, name, first ? "admin" : "member");
  return getUser(id)!;
}

export function updateProfile(id: string, p: { name: string; role: string; team: string; timezone?: string }) {
  db.prepare("UPDATE users SET name = ?, role = ?, team = ?, timezone = COALESCE(?, timezone) WHERE id = ?").run(
    p.name,
    p.role,
    p.team,
    p.timezone ?? null,
    id
  );
}

export function markOnboarded(id: string) {
  db.prepare("UPDATE users SET onboarded_at = COALESCE(onboarded_at, datetime('now')) WHERE id = ?").run(id);
}

export function listTeammates(user: User): User[] {
  return (db.prepare("SELECT * FROM users WHERE onboarded_at IS NOT NULL ORDER BY name").all() as unknown as User[]).filter(
    (u) => teamOf(u) === teamOf(user)
  );
}

/* ───────────── oauth state ───────────── */

export function createOAuthState(userId: string, connectorId: string, codeVerifier: string, returnTo: string) {
  const state = randomToken(24);
  db.prepare("DELETE FROM oauth_states WHERE created_at < datetime('now', '-15 minutes')").run();
  db.prepare("INSERT INTO oauth_states (state, user_id, connector_id, code_verifier, return_to) VALUES (?, ?, ?, ?, ?)").run(
    state,
    userId,
    connectorId,
    codeVerifier,
    returnTo
  );
  return state;
}

/** One-shot: returns and deletes the state if it's fresh and matches. */
export function consumeOAuthState(state: string, userId: string, connectorId: string) {
  const row = db
    .prepare(
      "SELECT * FROM oauth_states WHERE state = ? AND user_id = ? AND connector_id = ? AND created_at >= datetime('now', '-15 minutes')"
    )
    .get(state, userId, connectorId) as { code_verifier: string; return_to: string } | undefined;
  db.prepare("DELETE FROM oauth_states WHERE state = ?").run(state);
  return row;
}

/* ───────────── connections ───────────── */

export interface Connection {
  id: string;
  user_id: string;
  connector_id: string;
  mode: "live" | "mock";
  status: "connected" | "syncing" | "error";
  account_label: string | null;
  expires_at: string | null;
  scopes: string | null;
  stream_settings: Record<string, StreamSetting>;
  last_synced_at: string | null;
  last_error: string | null;
  created_at: string;
  /** 'oauth' (our own flow) or 'nango'. */
  provider?: string;
  /** The connection's id at Nango, so its webhooks find it. */
  external_ref?: string | null;
  last_full_sync_at?: string | null;
}

/** Record that a connection goes through Nango, and its Nango connection id. */
export function setConnectionProvider(userId: string, connectorId: string, provider: "oauth" | "nango", externalRef: string | null) {
  db.prepare("UPDATE connections SET provider = ?, external_ref = ? WHERE user_id = ? AND connector_id = ?").run(provider, externalRef, userId, connectorId);
}

export function connectionsByExternalRef(ref: string): Connection[] {
  return (db.prepare("SELECT * FROM connections WHERE external_ref = ?").all(ref) as unknown as ConnectionRow[]).map(toConnection);
}

/** Every connection, for the sync scheduler. */
export function allConnections(): Connection[] {
  return (db.prepare("SELECT * FROM connections ORDER BY last_synced_at").all() as unknown as ConnectionRow[]).map(toConnection);
}

export function markFullSync(userId: string, connectorId: string) {
  db.prepare("UPDATE connections SET last_full_sync_at = datetime('now') WHERE user_id = ? AND connector_id = ?").run(userId, connectorId);
}

type ConnectionRow = Omit<Connection, "stream_settings"> & {
  stream_settings: string;
  access_token_enc: string | null;
  refresh_token_enc: string | null;
};

const toConnection = ({ access_token_enc: _a, refresh_token_enc: _r, ...row }: ConnectionRow): Connection => ({
  ...row,
  stream_settings: JSON.parse(row.stream_settings),
});

export function listConnections(userId: string): Connection[] {
  return (db.prepare("SELECT * FROM connections WHERE user_id = ? ORDER BY created_at").all(userId) as unknown as ConnectionRow[]).map(
    toConnection
  );
}

export function getConnection(userId: string, connectorId: string): Connection | undefined {
  const row = db.prepare("SELECT * FROM connections WHERE user_id = ? AND connector_id = ?").get(userId, connectorId) as
    | ConnectionRow
    | undefined;
  return row && toConnection(row);
}

export function saveConnection(
  userId: string,
  connectorId: string,
  mode: "live" | "mock",
  tokens: TokenSet | null,
  accountLabel: string,
  streamSettings: Record<string, StreamSetting>
) {
  const enc = (v?: string) => (v ? encrypt(v, env.appSecret) : null);
  db.prepare(
    `INSERT INTO connections (id, user_id, connector_id, mode, status, account_label, access_token_enc, refresh_token_enc, expires_at, scopes, stream_settings)
     VALUES (?, ?, ?, ?, 'connected', ?, ?, ?, ?, ?, ?)
     ON CONFLICT (user_id, connector_id) DO UPDATE SET
       mode = excluded.mode, status = 'connected', account_label = excluded.account_label,
       access_token_enc = excluded.access_token_enc, refresh_token_enc = COALESCE(excluded.refresh_token_enc, connections.refresh_token_enc),
       expires_at = excluded.expires_at, scopes = excluded.scopes, last_error = NULL`
  ).run(
    randomUUID(),
    userId,
    connectorId,
    mode,
    accountLabel,
    enc(tokens?.accessToken),
    enc(tokens?.refreshToken),
    tokens?.expiresAt ?? null,
    tokens?.scopes ?? null,
    JSON.stringify(streamSettings)
  );
}

export function getConnectionTokens(userId: string, connectorId: string): TokenSet | null {
  const row = db
    .prepare("SELECT access_token_enc, refresh_token_enc, expires_at FROM connections WHERE user_id = ? AND connector_id = ?")
    .get(userId, connectorId) as Pick<ConnectionRow, "access_token_enc" | "refresh_token_enc" | "expires_at"> | undefined;
  if (!row?.access_token_enc) return null;
  return {
    accessToken: decrypt(row.access_token_enc, env.appSecret),
    refreshToken: row.refresh_token_enc ? decrypt(row.refresh_token_enc, env.appSecret) : undefined,
    expiresAt: row.expires_at ?? undefined,
  };
}

export function updateTokens(userId: string, connectorId: string, t: TokenSet) {
  db.prepare(
    `UPDATE connections SET access_token_enc = ?, refresh_token_enc = COALESCE(?, refresh_token_enc), expires_at = ?
     WHERE user_id = ? AND connector_id = ?`
  ).run(
    encrypt(t.accessToken, env.appSecret),
    t.refreshToken ? encrypt(t.refreshToken, env.appSecret) : null,
    t.expiresAt ?? null,
    userId,
    connectorId
  );
}

export function setConnectionStatus(userId: string, connectorId: string, status: Connection["status"], error?: string) {
  db.prepare(
    `UPDATE connections SET status = ?, last_error = ?, last_synced_at = CASE WHEN ? = 'connected' THEN datetime('now') ELSE last_synced_at END
     WHERE user_id = ? AND connector_id = ?`
  ).run(status, error ?? null, status, userId, connectorId);
}

export function setStreamSettings(userId: string, connectorId: string, settings: Record<string, StreamSetting>) {
  db.prepare("UPDATE connections SET stream_settings = ? WHERE user_id = ? AND connector_id = ?").run(
    JSON.stringify(settings),
    userId,
    connectorId
  );
}

export function deleteConnection(userId: string, connectorId: string) {
  db.prepare("DELETE FROM connections WHERE user_id = ? AND connector_id = ?").run(userId, connectorId);
  db.prepare("DELETE FROM entries WHERE owner_id = ? AND connector_id = ?").run(userId, connectorId);
}

/* ───────────── entries (the shared context store) ───────────── */

export interface Entry {
  id: string;
  owner_id: string;
  team: string;
  visibility: Visibility;
  location: string;
  source: "connector" | "agent" | "person";
  connector_id: string | null;
  stream: string | null;
  external_id: string | null;
  kind: string;
  title: string;
  body: string | null;
  url: string | null;
  author: string | null;
  occurred_at: string;
  meta: Record<string, unknown>;
  created_at: string;
  updated_at: string;
  owner_name?: string;
}

type EntryRow = Omit<Entry, "meta"> & { meta: string };
export const toEntry = (r: EntryRow): Entry => ({ ...r, meta: JSON.parse(r.meta || "{}") });

export interface EntryInput {
  visibility: Visibility;
  location: string;
  source: Entry["source"];
  connectorId?: string;
  stream?: string;
  externalId?: string;
  kind: string;
  title: string;
  body?: string;
  url?: string;
  author?: string;
  occurredAt: string;
  meta?: Record<string, unknown>;
}

/** Idempotent on (owner, connector, external id) so re-syncs update in place. */
export function upsertEntry(owner: User, e: EntryInput): string {
  return upsertEntryDetailed(owner, e).id;
}

/** Like upsertEntry, but also says whether the item is new (used to fire event-driven workflows). */
export function upsertEntryDetailed(owner: User, e: EntryInput): { id: string; created: boolean } {
  const before = e.externalId
    ? (db.prepare("SELECT id FROM entries WHERE owner_id = ? AND connector_id IS ? AND external_id = ?").get(owner.id, e.connectorId ?? null, e.externalId) as
        | { id: string }
        | undefined)
    : undefined;
  const id = randomUUID();
  const row = db
    .prepare(
      `INSERT INTO entries (id, owner_id, team, visibility, location, source, connector_id, stream, external_id, kind, title, body, url, author, occurred_at, meta)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (owner_id, connector_id, external_id) DO UPDATE SET
         team = excluded.team, visibility = excluded.visibility, location = excluded.location, kind = excluded.kind,
         title = excluded.title, body = excluded.body, url = excluded.url, author = excluded.author,
         occurred_at = excluded.occurred_at, meta = excluded.meta, updated_at = datetime('now')
       RETURNING id`
    )
    .get(
      id,
      owner.id,
      teamOf(owner),
      e.visibility,
      e.location,
      e.source,
      e.connectorId ?? null,
      e.stream ?? null,
      e.externalId ?? null,
      e.kind,
      e.title,
      e.body ?? null,
      e.url ?? null,
      e.author ?? null,
      e.occurredAt,
      JSON.stringify(e.meta ?? {})
    ) as { id: string };
  return { id: row.id, created: !before };
}

/** Remove connector entries that weren't seen in the latest sync of the given streams. */
export function pruneEntries(ownerId: string, connectorId: string, keepIds: string[]) {
  const placeholders = keepIds.map(() => "?").join(",") || "''";
  db.prepare(`DELETE FROM entries WHERE owner_id = ? AND connector_id = ? AND id NOT IN (${placeholders})`).run(
    ownerId,
    connectorId,
    ...keepIds
  );
}

export interface EntryQuery {
  /** Location prefix, e.g. "teams/platform" or "people/ana/calendar". */
  prefix?: string;
  q?: string;
  kind?: string;
  limit?: number;
}

/** Everything the viewer may read: their own entries, their team's, and the org's. */
export function queryEntries(viewer: User, { prefix, q, kind, limit = 50 }: EntryQuery = {}): Entry[] {
  const where = [`(e.visibility = 'org' OR (e.visibility = 'team' AND ${IN_MY_TEAMS("e.team")}) OR e.owner_id = ?)`];
  const params: (string | number)[] = [JSON.stringify(teamsOf(viewer)), viewer.id];
  if (prefix) {
    where.push("(e.location = ? OR e.location LIKE ? ESCAPE '\\')");
    params.push(prefix.replace(/\/$/, ""), prefix.replace(/\/$/, "").replace(/[%_\\]/g, (m) => `\\${m}`) + "/%");
  }
  if (q) {
    where.push("(e.title LIKE ? OR e.body LIKE ?)");
    params.push(`%${q}%`, `%${q}%`);
  }
  if (kind) {
    where.push("e.kind = ?");
    params.push(kind);
  }
  params.push(Math.min(Math.max(limit, 1), 200));
  return (db
    .prepare(
      `SELECT e.*, u.name AS owner_name FROM entries e JOIN users u ON u.id = e.owner_id
       WHERE ${where.join(" AND ")} ORDER BY e.occurred_at DESC LIMIT ?`
    )
    .all(...params) as unknown as EntryRow[]).map(toEntry);
}

/** Location tree with entry counts, for browsing. */
export function locationCounts(viewer: User): { location: string; count: number }[] {
  return db
    .prepare(
      `SELECT location, COUNT(*) AS count FROM entries e
       WHERE (e.visibility = 'org' OR (e.visibility = 'team' AND ${IN_MY_TEAMS("e.team")}) OR e.owner_id = ?)
       GROUP BY location ORDER BY location`
    )
    .all(JSON.stringify(teamsOf(viewer)), viewer.id) as unknown as { location: string; count: number }[];
}

export function countEntriesByConnector(ownerId: string): Record<string, number> {
  const rows = db
    .prepare("SELECT connector_id, COUNT(*) AS n FROM entries WHERE owner_id = ? AND connector_id IS NOT NULL GROUP BY connector_id")
    .all(ownerId) as { connector_id: string; n: number }[];
  return Object.fromEntries(rows.map((r) => [r.connector_id, r.n]));
}

/* ───────────── agent tokens ───────────── */

const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");

export function createApiToken(userId: string, name: string): string {
  const token = `hub_${randomToken(24)}`;
  db.prepare("INSERT INTO api_tokens (id, user_id, name, token_hash, prefix) VALUES (?, ?, ?, ?, ?)").run(
    randomUUID(),
    userId,
    name,
    hashToken(token),
    token.slice(0, 10)
  );
  return token;
}

export function listApiTokens(userId: string) {
  return db
    .prepare("SELECT id, name, prefix, last_used_at, created_at FROM api_tokens WHERE user_id = ? ORDER BY created_at DESC")
    .all(userId) as { id: string; name: string; prefix: string; last_used_at: string | null; created_at: string }[];
}

export function revokeApiToken(userId: string, id: string) {
  db.prepare("DELETE FROM api_tokens WHERE user_id = ? AND id = ?").run(userId, id);
}

export function userForApiToken(token: string): User | undefined {
  const row = db.prepare("SELECT id, user_id FROM api_tokens WHERE token_hash = ?").get(hashToken(token)) as
    | { id: string; user_id: string }
    | undefined;
  if (!row) return undefined;
  db.prepare("UPDATE api_tokens SET last_used_at = datetime('now') WHERE id = ?").run(row.id);
  return getUser(row.user_id);
}

/* ───────────── activity events ───────────── */

export function recordEvent(user: User | null, type: string, payload: Record<string, unknown> = {}, scope: "team" | "org" = "team") {
  const team = scope === "org" || !user ? null : teamOf(user);
  const res = db
    .prepare("INSERT INTO events (user_id, team, type, payload) VALUES (?, ?, ?, ?) RETURNING id, created_at")
    .get(user?.id ?? null, team, type, JSON.stringify(payload)) as { id: number; created_at: string };
  const event: HubEvent = {
    id: res.id,
    type,
    team,
    actor: user ? { id: user.id, name: user.name, handle: user.handle } : null,
    payload,
    at: new Date(res.created_at + "Z").toISOString(),
  };
  publish(event);
  return event;
}

export function recentEvents(viewer: User, limit = 30): HubEvent[] {
  const rows = db
    .prepare(
      `SELECT ev.*, u.name AS actor_name, u.handle AS actor_handle FROM events ev LEFT JOIN users u ON u.id = ev.user_id
       WHERE ev.team IS NULL OR ev.team = ? ORDER BY ev.id DESC LIMIT ?`
    )
    .all(teamOf(viewer), limit) as {
    id: number;
    user_id: string | null;
    team: string | null;
    type: string;
    payload: string;
    created_at: string;
    actor_name: string | null;
    actor_handle: string | null;
  }[];
  return rows.map((r) => ({
    id: r.id,
    type: r.type,
    team: r.team,
    actor: r.user_id ? { id: r.user_id, name: r.actor_name ?? "", handle: r.actor_handle ?? "" } : null,
    payload: JSON.parse(r.payload),
    at: new Date(r.created_at + "Z").toISOString(),
  }));
}
