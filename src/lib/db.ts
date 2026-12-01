import "server-only";
import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { env } from "./env";

/**
 * Storage for the hub. SQLite (Node's built-in driver) keeps the scaffold dependency-free;
 * every query lives in `repo.ts`, so moving to Postgres later touches one file.
 */
const MIGRATIONS: string[] = [
  `CREATE TABLE users (
     id TEXT PRIMARY KEY,
     email TEXT NOT NULL UNIQUE,
     handle TEXT NOT NULL UNIQUE,
     name TEXT NOT NULL,
     role TEXT,
     team TEXT,
     onboarded_at TEXT,
     created_at TEXT NOT NULL DEFAULT (datetime('now'))
   );
   CREATE TABLE oauth_states (
     state TEXT PRIMARY KEY,
     user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     connector_id TEXT NOT NULL,
     code_verifier TEXT NOT NULL,
     return_to TEXT NOT NULL,
     created_at TEXT NOT NULL DEFAULT (datetime('now'))
   );
   CREATE TABLE connections (
     id TEXT PRIMARY KEY,
     user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     connector_id TEXT NOT NULL,
     mode TEXT NOT NULL CHECK (mode IN ('live','mock')),
     status TEXT NOT NULL CHECK (status IN ('connected','syncing','error')),
     account_label TEXT,
     access_token_enc TEXT,
     refresh_token_enc TEXT,
     expires_at TEXT,
     scopes TEXT,
     stream_settings TEXT NOT NULL DEFAULT '{}',
     last_synced_at TEXT,
     last_error TEXT,
     created_at TEXT NOT NULL DEFAULT (datetime('now')),
     UNIQUE (user_id, connector_id)
   );
   -- The shared context store ("the factory"). Tools, agents and people all write here;
   -- every entry is routed to a location and carries a visibility.
   CREATE TABLE entries (
     id TEXT PRIMARY KEY,
     owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     team TEXT NOT NULL,
     visibility TEXT NOT NULL CHECK (visibility IN ('private','team','org')),
     location TEXT NOT NULL,
     source TEXT NOT NULL CHECK (source IN ('connector','agent','person')),
     connector_id TEXT,
     stream TEXT,
     external_id TEXT,
     kind TEXT NOT NULL,
     title TEXT NOT NULL,
     body TEXT,
     url TEXT,
     author TEXT,
     occurred_at TEXT NOT NULL,
     -- Kind-specific JSON.
     meta TEXT NOT NULL DEFAULT '{}',
     created_at TEXT NOT NULL DEFAULT (datetime('now')),
     updated_at TEXT NOT NULL DEFAULT (datetime('now')),
     UNIQUE (owner_id, connector_id, external_id)
   );
   CREATE INDEX entries_location ON entries(location);
   CREATE INDEX entries_owner_time ON entries(owner_id, occurred_at DESC);
   CREATE INDEX entries_team_vis ON entries(team, visibility);
   -- Personal access tokens so a user's agents can read/write the store.
   CREATE TABLE api_tokens (
     id TEXT PRIMARY KEY,
     user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     name TEXT NOT NULL,
     token_hash TEXT NOT NULL UNIQUE,
     prefix TEXT NOT NULL,
     last_used_at TEXT,
     created_at TEXT NOT NULL DEFAULT (datetime('now'))
   );
   -- Factories: shared agents that run as central infrastructure. Personal agents send them
   -- requests; managers see every run and ship new versions, so the work improves centrally.
   CREATE TABLE factories (
     id TEXT PRIMARY KEY,
     slug TEXT NOT NULL UNIQUE,
     name TEXT NOT NULL,
     description TEXT NOT NULL,
     team TEXT NOT NULL,
     visibility TEXT NOT NULL CHECK (visibility IN ('team','org')),
     manager_id TEXT NOT NULL REFERENCES users(id),
     triggers TEXT NOT NULL DEFAULT '[]',
     current_version INTEGER NOT NULL DEFAULT 1,
     status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('draft','active','paused')),
     created_at TEXT NOT NULL DEFAULT (datetime('now')),
     updated_at TEXT NOT NULL DEFAULT (datetime('now'))
   );
   CREATE TABLE factory_versions (
     factory_id TEXT NOT NULL REFERENCES factories(id) ON DELETE CASCADE,
     version INTEGER NOT NULL,
     instructions TEXT NOT NULL,
     changelog TEXT,
     author_id TEXT REFERENCES users(id),
     created_at TEXT NOT NULL DEFAULT (datetime('now')),
     PRIMARY KEY (factory_id, version)
   );
   CREATE TABLE factory_runs (
     id TEXT PRIMARY KEY,
     factory_id TEXT NOT NULL REFERENCES factories(id) ON DELETE CASCADE,
     version INTEGER NOT NULL,
     requester_id TEXT NOT NULL REFERENCES users(id),
     via TEXT,
     input TEXT NOT NULL,
     status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','running','succeeded','failed')),
     output TEXT,
     error TEXT,
     rating INTEGER CHECK (rating IN (-1, 1)),
     feedback TEXT,
     created_at TEXT NOT NULL DEFAULT (datetime('now')),
     completed_at TEXT
   );
   CREATE INDEX factory_runs_factory ON factory_runs(factory_id, created_at DESC);
   CREATE TABLE events (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
     team TEXT,
     type TEXT NOT NULL,
     payload TEXT NOT NULL DEFAULT '{}',
     created_at TEXT NOT NULL DEFAULT (datetime('now'))
   );`,
];

function open(): DatabaseSync {
  const file = path.resolve(env.databasePath);
  mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
  db.exec("CREATE TABLE IF NOT EXISTS _migrations (version INTEGER PRIMARY KEY)");
  const row = db.prepare("SELECT MAX(version) AS v FROM _migrations").get() as { v: number | null };
  for (let v = (row.v ?? 0) + 1; v <= MIGRATIONS.length; v++) {
    db.exec("BEGIN");
    try {
      db.exec(MIGRATIONS[v - 1]);
      db.prepare("INSERT INTO _migrations (version) VALUES (?)").run(v);
      db.exec("COMMIT");
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }
  }
  return db;
}

/**
 * node:sqlite returns null-prototype row objects, which React refuses to pass to client
 * components. Wrap statements so every row comes back as a plain object.
 */
function withPlainRows(raw: DatabaseSync): DatabaseSync {
  const plain = <T>(row: T): T => (row && typeof row === "object" ? ({ ...row } as T) : row);
  return new Proxy(raw, {
    get(target, prop, receiver) {
      if (prop !== "prepare") {
        const v = Reflect.get(target, prop, receiver);
        return typeof v === "function" ? v.bind(target) : v;
      }
      return (sql: string) => {
        const stmt = target.prepare(sql);
        return new Proxy(stmt, {
          get(s, p) {
            const v = Reflect.get(s, p, s);
            if (p === "get") return (...args: never[]) => plain(stmt.get(...args));
            if (p === "all") return (...args: never[]) => stmt.all(...args).map(plain);
            return typeof v === "function" ? v.bind(s) : v;
          },
        });
      };
    },
  });
}

const g = globalThis as unknown as { __hubDb?: DatabaseSync };

/** Opened lazily on first use, so `next build` (which imports routes in parallel workers) never touches the file. */
export const db: DatabaseSync = new Proxy({} as DatabaseSync, {
  get(_t, prop) {
    const real = g.__hubDb ?? (g.__hubDb = withPlainRows(open()));
    const v = Reflect.get(real, prop);
    return typeof v === "function" ? v.bind(real) : v;
  },
});
