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
   -- The shared context store ("the skill"). Tools, agents and people all write here;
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
   -- Skills: shared agents that run as central infrastructure. Personal agents send them
   -- requests; managers see every run and ship new versions, so the work improves centrally.
   CREATE TABLE skills (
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
   CREATE TABLE skill_versions (
     skill_id TEXT NOT NULL REFERENCES skills(id) ON DELETE CASCADE,
     version INTEGER NOT NULL,
     instructions TEXT NOT NULL,
     changelog TEXT,
     author_id TEXT REFERENCES users(id),
     created_at TEXT NOT NULL DEFAULT (datetime('now')),
     PRIMARY KEY (skill_id, version)
   );
   CREATE TABLE skill_runs (
     id TEXT PRIMARY KEY,
     skill_id TEXT NOT NULL REFERENCES skills(id) ON DELETE CASCADE,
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
   CREATE INDEX skill_runs_skill ON skill_runs(skill_id, created_at DESC);
   CREATE TABLE events (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
     team TEXT,
     type TEXT NOT NULL,
     payload TEXT NOT NULL DEFAULT '{}',
     created_at TEXT NOT NULL DEFAULT (datetime('now'))
   );`,
  `ALTER TABLE users ADD COLUMN timezone TEXT;
   -- Workflows: a trigger (schedule or event) plus steps that run skills or hand a task to the owner's agent.
   CREATE TABLE workflows (
     id TEXT PRIMARY KEY,
     owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     team TEXT NOT NULL,
     visibility TEXT NOT NULL CHECK (visibility IN ('private','team')),
     name TEXT NOT NULL,
     description TEXT NOT NULL DEFAULT '',
     trigger_type TEXT NOT NULL CHECK (trigger_type IN ('schedule','event')),
     schedule TEXT,
     event TEXT,
     steps TEXT NOT NULL DEFAULT '[]',
     status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused')),
     origin TEXT NOT NULL DEFAULT 'user',
     next_run_at TEXT,
     last_run_at TEXT,
     created_at TEXT NOT NULL DEFAULT (datetime('now'))
   );
   CREATE INDEX workflows_due ON workflows(status, trigger_type, next_run_at);
   CREATE TABLE workflow_runs (
     id TEXT PRIMARY KEY,
     workflow_id TEXT NOT NULL REFERENCES workflows(id) ON DELETE CASCADE,
     cause TEXT NOT NULL,
     skill_run_ids TEXT NOT NULL DEFAULT '[]',
     created_at TEXT NOT NULL DEFAULT (datetime('now'))
   );
   -- Per-person state of automatic suggestions (accepted or dismissed), keyed by a stable suggestion key.
   CREATE TABLE suggestion_state (
     user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     key TEXT NOT NULL,
     status TEXT NOT NULL CHECK (status IN ('accepted','dismissed')),
     created_at TEXT NOT NULL DEFAULT (datetime('now')),
     PRIMARY KEY (user_id, key)
   );`,
  `-- Drive: uploaded files. Bytes live on disk (FILES_PATH); each file is also an entry in the
   -- context store, so it's searchable and routed with the same private/team/org sharing.
   CREATE TABLE files (
     id TEXT PRIMARY KEY,
     owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     entry_id TEXT REFERENCES entries(id) ON DELETE SET NULL,
     team TEXT NOT NULL,
     visibility TEXT NOT NULL CHECK (visibility IN ('private','team','org')),
     name TEXT NOT NULL,
     mime TEXT NOT NULL,
     size INTEGER NOT NULL,
     sha256 TEXT NOT NULL,
     -- 'upload' from a person or agent; 'generated' when a skill run produced it.
     origin TEXT NOT NULL DEFAULT 'upload' CHECK (origin IN ('upload','generated')),
     skill_run_id TEXT REFERENCES skill_runs(id) ON DELETE SET NULL,
     generated_by TEXT,
     created_at TEXT NOT NULL DEFAULT (datetime('now'))
   );
   CREATE INDEX files_owner ON files(owner_id, created_at DESC);`,
  `-- Toolbox tools (web.search, web.scrape, …) each skill is allowed to call.
   ALTER TABLE skills ADD COLUMN tools TEXT NOT NULL DEFAULT '[]';`,
  `-- Memory ontology: typed objects (projects, tasks, documents, people, teams, customers) mapped
   -- from entries, the relations between them, and a vector index over entries and objects.
   CREATE TABLE objects (
     id TEXT PRIMARY KEY,
     type TEXT NOT NULL CHECK (type IN ('project','task','document','person','team','customer')),
     -- Identity within its type (email, domain, slug, or the source entry for records).
     key TEXT NOT NULL,
     title TEXT NOT NULL,
     props TEXT NOT NULL DEFAULT '{}',
     -- 'org' for directory objects everyone may see (people and teams from the user list).
     -- Otherwise NULL: visible only through an entry the viewer can read.
     base_visibility TEXT CHECK (base_visibility IN ('org')),
     created_at TEXT NOT NULL DEFAULT (datetime('now')),
     updated_at TEXT NOT NULL DEFAULT (datetime('now')),
     UNIQUE (type, key)
   );
   CREATE INDEX objects_type ON objects(type, updated_at DESC);
   -- Which entries an object came from ('record': the entry is the object, 'mention': it names it).
   CREATE TABLE entry_objects (
     entry_id TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
     object_id TEXT NOT NULL REFERENCES objects(id) ON DELETE CASCADE,
     role TEXT NOT NULL CHECK (role IN ('record','mention')),
     PRIMARY KEY (entry_id, object_id, role)
   );
   CREATE INDEX entry_objects_object ON entry_objects(object_id);
   -- Typed relations. entry_id is the evidence; NULL means a directory fact visible to everyone.
   CREATE TABLE links (
     id INTEGER PRIMARY KEY,
     from_id TEXT NOT NULL REFERENCES objects(id) ON DELETE CASCADE,
     rel TEXT NOT NULL,
     to_id TEXT NOT NULL REFERENCES objects(id) ON DELETE CASCADE,
     entry_id TEXT REFERENCES entries(id) ON DELETE CASCADE,
     UNIQUE (from_id, rel, to_id, entry_id)
   );
   CREATE INDEX links_from ON links(from_id);
   CREATE INDEX links_to ON links(to_id);
   -- Vectors for entries ('entry:<id>') and objects ('object:<id>'), one row per model.
   CREATE TABLE embeddings (
     ref TEXT NOT NULL,
     model TEXT NOT NULL,
     vec BLOB NOT NULL,
     text_hash TEXT NOT NULL,
     updated_at TEXT NOT NULL DEFAULT (datetime('now')),
     PRIMARY KEY (ref, model)
   );`,
  `-- Workflow results, human review on skills, roles, version history, doc freshness, audit log.
   ALTER TABLE workflow_runs ADD COLUMN task_entry_ids TEXT NOT NULL DEFAULT '[]';
   ALTER TABLE skill_runs ADD COLUMN workflow_run_id TEXT;
   -- NULL: no review needed. 'pending' until the skill's manager approves or sends it back.
   ALTER TABLE skill_runs ADD COLUMN review_status TEXT CHECK (review_status IN ('pending','approved','changes_requested'));
   ALTER TABLE skill_runs ADD COLUMN reviewed_by TEXT REFERENCES users(id) ON DELETE SET NULL;
   ALTER TABLE skill_runs ADD COLUMN review_note TEXT;
   ALTER TABLE skills ADD COLUMN review_required INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE users ADD COLUMN access TEXT NOT NULL DEFAULT 'member' CHECK (access IN ('admin','member'));
   UPDATE users SET access = 'admin' WHERE id = (SELECT id FROM users ORDER BY created_at, rowid LIMIT 1);
   -- Every distinct version of an item's title and body, newest last.
   CREATE TABLE entry_versions (
     id INTEGER PRIMARY KEY,
     entry_id TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
     version INTEGER NOT NULL,
     title TEXT NOT NULL,
     body TEXT,
     changed_by TEXT,
     change_kind TEXT NOT NULL DEFAULT 'sync',
     note TEXT,
     created_at TEXT NOT NULL DEFAULT (datetime('now')),
     UNIQUE (entry_id, version)
   );
   -- Drafted fixes for documents whose facts newer items contradict. The doc's owner decides.
   CREATE TABLE doc_updates (
     id TEXT PRIMARY KEY,
     entry_id TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
     evidence_entry_id TEXT REFERENCES entries(id) ON DELETE SET NULL,
     owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     old_text TEXT NOT NULL,
     new_text TEXT NOT NULL,
     reason TEXT NOT NULL,
     detector TEXT NOT NULL DEFAULT 'rules',
     status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','dismissed')),
     decided_by TEXT REFERENCES users(id) ON DELETE SET NULL,
     decided_at TEXT,
     created_at TEXT NOT NULL DEFAULT (datetime('now')),
     UNIQUE (entry_id, old_text, new_text)
   );
   CREATE INDEX doc_updates_owner ON doc_updates(owner_id, status);
   -- Who did what, from where (web, api, mcp, agent, system). Admins read it in Settings.
   CREATE TABLE audit_log (
     id INTEGER PRIMARY KEY,
     actor_id TEXT REFERENCES users(id) ON DELETE SET NULL,
     actor_label TEXT NOT NULL,
     via TEXT NOT NULL,
     action TEXT NOT NULL,
     target TEXT,
     detail TEXT NOT NULL DEFAULT '{}',
     created_at TEXT NOT NULL DEFAULT (datetime('now'))
   );
   CREATE INDEX audit_log_time ON audit_log(id DESC);`,
  `-- Drive files edited in the hub keep every version (older bytes live next to the current file).
   ALTER TABLE files ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
   CREATE TABLE file_versions (
     file_id TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
     version INTEGER NOT NULL,
     size INTEGER NOT NULL,
     sha256 TEXT NOT NULL,
     author_id TEXT REFERENCES users(id) ON DELETE SET NULL,
     note TEXT,
     created_at TEXT NOT NULL DEFAULT (datetime('now')),
     PRIMARY KEY (file_id, version)
   );
   INSERT INTO file_versions (file_id, version, size, sha256, author_id, note, created_at)
     SELECT id, 1, size, sha256, owner_id, 'Uploaded', created_at FROM files;`,
  `-- pragma:foreign_keys_off
   -- CompanyOS Memory: meetings and quarterly plans join the core types; objects can live in a
   -- teamspace (an access-controlled container) instead of only inheriting access from items.
   CREATE TABLE objects_v2 (
     id TEXT PRIMARY KEY,
     type TEXT NOT NULL CHECK (type IN ('project','task','document','person','team','customer','meeting','plan')),
     key TEXT NOT NULL,
     title TEXT NOT NULL,
     props TEXT NOT NULL DEFAULT '{}',
     base_visibility TEXT CHECK (base_visibility IN ('org')),
     -- 'org' (General), 'team:<slug>' or 'user:<id>' (Private). NULL: access comes from items.
     space TEXT,
     created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
     created_at TEXT NOT NULL DEFAULT (datetime('now')),
     updated_at TEXT NOT NULL DEFAULT (datetime('now')),
     UNIQUE (type, key)
   );
   INSERT INTO objects_v2 (id, type, key, title, props, base_visibility, created_at, updated_at)
     SELECT id, type, key, title, props, base_visibility, created_at, updated_at FROM objects;
   DROP TABLE objects;
   ALTER TABLE objects_v2 RENAME TO objects;
   CREATE INDEX objects_type ON objects(type, updated_at DESC);
   CREATE INDEX objects_space ON objects(space);
   -- Teamspaces beyond each person's home team. Membership is access: members read the
   -- teamspace's objects and every item shared with that team.
   CREATE TABLE teamspaces (
     slug TEXT PRIMARY KEY,
     name TEXT NOT NULL,
     description TEXT,
     created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
     created_at TEXT NOT NULL DEFAULT (datetime('now'))
   );
   CREATE TABLE team_members (
     user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     team TEXT NOT NULL,
     added_by TEXT REFERENCES users(id) ON DELETE SET NULL,
     created_at TEXT NOT NULL DEFAULT (datetime('now')),
     PRIMARY KEY (user_id, team)
   );
   CREATE INDEX team_members_team ON team_members(team);
   -- Small databases inside any record (a draft tracker inside a project) or a teamspace.
   CREATE TABLE collections (
     id TEXT PRIMARY KEY,
     parent_id TEXT REFERENCES objects(id) ON DELETE CASCADE,
     space TEXT,
     title TEXT NOT NULL,
     template TEXT NOT NULL DEFAULT 'blank',
     -- Each column may list the groups allowed to read it (column-level permissions).
     columns TEXT NOT NULL DEFAULT '[]',
     -- 'author': people see only the rows they wrote (row-level permissions); managers see all.
     row_access TEXT NOT NULL DEFAULT 'all' CHECK (row_access IN ('all','author')),
     created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
     created_at TEXT NOT NULL DEFAULT (datetime('now')),
     updated_at TEXT NOT NULL DEFAULT (datetime('now')),
     CHECK (parent_id IS NOT NULL OR space IS NOT NULL)
   );
   CREATE INDEX collections_parent ON collections(parent_id);
   CREATE TABLE collection_rows (
     id TEXT PRIMARY KEY,
     collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
     seq INTEGER NOT NULL,
     cells TEXT NOT NULL DEFAULT '{}',
     created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
     created_at TEXT NOT NULL DEFAULT (datetime('now')),
     updated_at TEXT NOT NULL DEFAULT (datetime('now')),
     UNIQUE (collection_id, seq)
   );
   -- Extra properties on a core database (e.g. Salary on People). readers: groups allowed to
   -- read it ([] = anyone who can see the record). Values live apart from props so a restricted
   -- value never leaves the database for someone outside those groups.
   CREATE TABLE object_fields (
     type TEXT NOT NULL,
     key TEXT NOT NULL,
     label TEXT NOT NULL,
     kind TEXT NOT NULL DEFAULT 'text',
     readers TEXT NOT NULL DEFAULT '[]',
     created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
     created_at TEXT NOT NULL DEFAULT (datetime('now')),
     PRIMARY KEY (type, key)
   );
   CREATE TABLE object_field_values (
     object_id TEXT NOT NULL REFERENCES objects(id) ON DELETE CASCADE,
     key TEXT NOT NULL,
     value TEXT NOT NULL,
     updated_by TEXT REFERENCES users(id) ON DELETE SET NULL,
     updated_at TEXT NOT NULL DEFAULT (datetime('now')),
     PRIMARY KEY (object_id, key)
   );
   -- Continuous sync: Nango-backed connections, and a cursor per connection and stream so
   -- scheduled pulls and webhook pushes only fetch what changed.
   ALTER TABLE connections ADD COLUMN provider TEXT NOT NULL DEFAULT 'oauth';
   ALTER TABLE connections ADD COLUMN last_full_sync_at TEXT;
   -- The connection's id at the provider platform (Nango), so webhooks find it.
   ALTER TABLE connections ADD COLUMN external_ref TEXT;
   CREATE INDEX connections_external ON connections(external_ref);
   CREATE TABLE sync_state (
     connection_id TEXT NOT NULL REFERENCES connections(id) ON DELETE CASCADE,
     stream TEXT NOT NULL,
     state TEXT,
     updated_at TEXT NOT NULL DEFAULT (datetime('now')),
     PRIMARY KEY (connection_id, stream)
   );`
];

function open(): DatabaseSync {
  const file = path.resolve(env.databasePath);
  mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
  db.exec("CREATE TABLE IF NOT EXISTS _migrations (version INTEGER PRIMARY KEY)");
  const row = db.prepare("SELECT MAX(version) AS v FROM _migrations").get() as { v: number | null };
  for (let v = (row.v ?? 0) + 1; v <= MIGRATIONS.length; v++) {
    // Rebuilding a table that others reference needs foreign keys off (outside the transaction),
    // or dropping the old table would cascade-delete every row that points at it.
    const noFk = MIGRATIONS[v - 1].startsWith("-- pragma:foreign_keys_off");
    if (noFk) db.exec("PRAGMA foreign_keys = OFF");
    db.exec("BEGIN");
    try {
      db.exec(MIGRATIONS[v - 1]);
      db.prepare("INSERT INTO _migrations (version) VALUES (?)").run(v);
      if (noFk && (db.prepare("PRAGMA foreign_key_check").all() as unknown[]).length) throw new Error(`Migration ${v} broke a foreign key`);
      db.exec("COMMIT");
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    } finally {
      if (noFk) db.exec("PRAGMA foreign_keys = ON");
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
