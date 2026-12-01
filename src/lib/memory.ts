import "server-only";
import { randomUUID } from "node:crypto";
import { db } from "./db";
import { slugify } from "./routing";
import { listTeammates, teamOf, toEntry, upsertEntryDetailed, type Entry, type EntryInput, type User } from "./repo";
import type { ItemRefs } from "./connectors/types";
import { RELATIONS, TYPES, type ObjectType, type Relation } from "./ontology";
import { checkFreshness } from "./freshness";
import { LOCAL_MODEL, cosine, fromBlob, localEmbed, remoteModel, textHash, toBlob, tokenize } from "./embeddings";

/**
 * Memory: every item saved to the hub is mapped onto the ontology (see ontology.ts) as soon as
 * it lands, and indexed for vector search. Visibility always comes from the items: an object is
 * visible to you when at least one item it came from is, so mapping never widens access.
 */

export interface MemoryObject {
  id: string;
  type: ObjectType;
  key: string;
  title: string;
  props: Record<string, string>;
  base_visibility: "org" | null;
  updated_at: string;
  link_count?: number;
  source_count?: number;
}

type ObjectRow = Omit<MemoryObject, "props"> & { props: string };
const toObject = (r: ObjectRow): MemoryObject => ({ ...r, props: JSON.parse(r.props || "{}") });

const keyOf = (s: string) => slugify(s.replace(/[/.:]+/g, " "), "x");

/* ───────────── visibility ───────────── */

const ENTRY_VISIBLE = "(e.visibility = 'org' OR (e.visibility = 'team' AND e.team = ?) OR e.owner_id = ?)";
const OBJECT_VISIBLE = `(o.base_visibility = 'org' OR EXISTS (SELECT 1 FROM entry_objects eo JOIN entries e ON e.id = eo.entry_id WHERE eo.object_id = o.id AND ${ENTRY_VISIBLE}))`;
const LINK_VISIBLE = `(l.entry_id IS NULL OR EXISTS (SELECT 1 FROM entries e WHERE e.id = l.entry_id AND ${ENTRY_VISIBLE}))`;
const vis = (u: User) => [teamOf(u), u.id];

/* ───────────── writing ───────────── */

export interface SaveOptions {
  refs?: ItemRefs;
  /** Who made this change, for version history (defaults to the owner). */
  changedBy?: string;
  changeKind?: "sync" | "edit" | "agent" | "approved_update" | "restore";
  note?: string;
}

/** Save an item and map it into Memory. Use this instead of upsertEntry everywhere. */
export function saveToMemory(owner: User, input: EntryInput & SaveOptions): { id: string; created: boolean } {
  const { refs, changedBy, changeKind, note, ...rest } = input;
  const meta: Record<string, unknown> = { ...(rest.meta ?? {}), ...(refs ? { refs } : {}) };
  let body = rest.body;
  // An approved fix made in Memory survives re-syncs until the source itself changes.
  const prior = rest.externalId
    ? (db.prepare("SELECT body, meta FROM entries WHERE owner_id = ? AND connector_id IS ? AND external_id = ?").get(owner.id, rest.connectorId ?? null, rest.externalId) as
        | { body: string | null; meta: string }
        | undefined)
    : undefined;
  const hubEdit = prior ? (JSON.parse(prior.meta || "{}").hub_edit as HubEdit | undefined) : undefined;
  if (hubEdit && hubEdit.source_hash === textHash(rest.body ?? "")) {
    body = prior!.body ?? undefined;
    meta.hub_edit = hubEdit;
  }
  const saved = upsertEntryDetailed(owner, { ...rest, body, meta });
  const changed = recordVersion(saved.id, changedBy ?? owner.id, changeKind ?? (rest.source === "connector" ? "sync" : rest.source === "agent" ? "agent" : "edit"), note);
  const touched = mapEntry(owner, saved.id);
  indexEntry(saved.id);
  for (const id of touched) indexObject(id);
  if (changed)
    try {
      checkFreshness(saved.id);
    } catch (err) {
      console.warn("[freshness]", err);
    }
  return saved;
}

interface HubEdit {
  /** Hash of the body the source app last sent, so we know when the source changed underneath. */
  source_hash: string;
  by: string;
  at: string;
}

/* ───────────── version history ───────────── */

export interface EntryVersion {
  version: number;
  title: string;
  body: string | null;
  changed_by: string | null;
  changed_by_name: string | null;
  change_kind: string;
  note: string | null;
  created_at: string;
}

function recordVersion(entryId: string, changedBy: string | null, kind: string, note?: string): boolean {
  const cur = db.prepare("SELECT title, body FROM entries WHERE id = ?").get(entryId) as { title: string; body: string | null } | undefined;
  if (!cur) return false;
  const last = db.prepare("SELECT version, title, body FROM entry_versions WHERE entry_id = ? ORDER BY version DESC LIMIT 1").get(entryId) as
    | { version: number; title: string; body: string | null }
    | undefined;
  if (last && last.title === cur.title && (last.body ?? "") === (cur.body ?? "")) return false;
  db.prepare("INSERT INTO entry_versions (entry_id, version, title, body, changed_by, change_kind, note) VALUES (?, ?, ?, ?, ?, ?, ?)").run(
    entryId,
    (last?.version ?? 0) + 1,
    cur.title,
    cur.body,
    changedBy,
    kind,
    note ?? null
  );
  return true;
}

/** An item the viewer may read, or undefined. */
export function getEntryFor(viewer: User, entryId: string): Entry | undefined {
  const row = db
    .prepare(`SELECT e.*, u.name AS owner_name FROM entries e JOIN users u ON u.id = e.owner_id WHERE e.id = ? AND ${ENTRY_VISIBLE}`)
    .get(entryId, ...vis(viewer));
  return row ? toEntry(row as never) : undefined;
}

export function listEntryVersions(viewer: User, entryId: string): EntryVersion[] {
  if (!getEntryFor(viewer, entryId)) return [];
  return db
    .prepare(
      `SELECT v.version, v.title, v.body, v.changed_by, u.name AS changed_by_name, v.change_kind, v.note, v.created_at
       FROM entry_versions v LEFT JOIN users u ON u.id = v.changed_by WHERE v.entry_id = ? ORDER BY v.version DESC`
    )
    .all(entryId) as unknown as EntryVersion[];
}

/**
 * Change an item's body in Memory (an approved doc update, or a restore). Keeps a version, and
 * remembers what the source app last said so a re-sync doesn't undo the edit.
 */
export function editEntryBody(actor: User, entryId: string, body: string, kind: "approved_update" | "restore" | "edit", note?: string) {
  const row = db.prepare("SELECT owner_id, body, meta FROM entries WHERE id = ?").get(entryId) as { owner_id: string; body: string | null; meta: string } | undefined;
  if (!row) throw new Error("Item not found");
  const meta = JSON.parse(row.meta || "{}");
  const prev = meta.hub_edit as HubEdit | undefined;
  meta.hub_edit = { source_hash: prev?.source_hash ?? textHash(row.body ?? ""), by: actor.id, at: new Date().toISOString() } satisfies HubEdit;
  db.prepare("UPDATE entries SET body = ?, meta = ?, updated_at = datetime('now') WHERE id = ?").run(body, JSON.stringify(meta), entryId);
  recordVersion(entryId, actor.id, kind, note);
  const owner = db.prepare("SELECT * FROM users WHERE id = ?").get(row.owner_id) as unknown as User;
  const touched = mapEntry(owner, entryId);
  indexEntry(entryId);
  for (const id of touched) indexObject(id);
}

function upsertObject(type: ObjectType, key: string, title: string, props: Record<string, string | undefined> = {}, base: "org" | null = null): string {
  const clean = Object.fromEntries(Object.entries(props).filter(([, v]) => v != null && v !== "")) as Record<string, string>;
  const existing = db.prepare("SELECT id, props, base_visibility FROM objects WHERE type = ? AND key = ?").get(type, key) as
    | { id: string; props: string; base_visibility: string | null }
    | undefined;
  if (existing) {
    const merged = { ...JSON.parse(existing.props), ...clean };
    db.prepare("UPDATE objects SET title = ?, props = ?, base_visibility = COALESCE(base_visibility, ?), updated_at = datetime('now') WHERE id = ?").run(
      title,
      JSON.stringify(merged),
      base,
      existing.id
    );
    return existing.id;
  }
  const id = randomUUID();
  db.prepare("INSERT INTO objects (id, type, key, title, props, base_visibility) VALUES (?, ?, ?, ?, ?, ?)").run(id, type, key, title, JSON.stringify(clean), base);
  return id;
}

function link(from: string, rel: Relation, to: string, entryId: string | null) {
  if (from === to) return;
  db.prepare("INSERT OR IGNORE INTO links (from_id, rel, to_id, entry_id) VALUES (?, ?, ?, ?)").run(from, rel, to, entryId);
}

function attach(entryId: string, objectId: string, role: "record" | "mention") {
  db.prepare("INSERT OR IGNORE INTO entry_objects (entry_id, object_id, role) VALUES (?, ?, ?)").run(entryId, objectId, role);
}

/** People and teams from the user directory are visible to everyone. */
export function syncDirectory(user: User): { person: string; team: string | null } {
  const person = upsertObject("person", `email:${user.email.toLowerCase()}`, user.name, { email: user.email, role: user.role ?? undefined }, "org");
  // Fold a name-only person (from an earlier mention) into this one.
  const byName = db.prepare("SELECT id FROM objects WHERE type = 'person' AND key = ?").get(`name:${keyOf(user.name)}`) as { id: string } | undefined;
  if (byName) mergeInto(byName.id, person);
  let team: string | null = null;
  if (user.team) {
    team = upsertObject("team", teamOf(user), user.team, {}, "org");
    db.prepare("DELETE FROM links WHERE from_id = ? AND rel = 'member_of' AND entry_id IS NULL AND to_id != ?").run(person, team);
    link(person, "member_of", team, null);
  }
  return { person, team };
}

function mergeInto(from: string, to: string) {
  db.prepare("UPDATE OR IGNORE entry_objects SET object_id = ? WHERE object_id = ?").run(to, from);
  db.prepare("UPDATE OR IGNORE links SET from_id = ? WHERE from_id = ?").run(to, from);
  db.prepare("UPDATE OR IGNORE links SET to_id = ? WHERE to_id = ?").run(to, from);
  db.prepare("DELETE FROM objects WHERE id = ?").run(from);
}

function resolvePerson(name: string, owner: User): string {
  const n = name.trim().replace(/^@/, "");
  const exact = db.prepare("SELECT id FROM objects WHERE type = 'person' AND lower(title) = lower(?)").get(n) as { id: string } | undefined;
  if (exact) return exact.id;
  if (!/\s/.test(n)) {
    // "Priya" → "Priya Shah" when exactly one teammate has that first name.
    const mates = [owner, ...listTeammates(owner)].filter((u) => u.name.split(/\s+/)[0].toLowerCase() === n.toLowerCase());
    if (mates.length === 1) return syncDirectory(mates[0]).person;
  }
  return upsertObject("person", `name:${keyOf(n)}`, n);
}

function resolveCustomer(name: string, domain?: string): string {
  const existing = db.prepare("SELECT id FROM objects WHERE type = 'customer' AND (lower(title) = lower(?) OR key = ?)").get(name, keyOf(name)) as
    | { id: string }
    | undefined;
  if (existing) {
    if (domain) upsertObject("customer", keyOf(name), name, { domain });
    return existing.id;
  }
  return upsertObject("customer", keyOf(name), name, { domain });
}

const projectTitle = (p: string) => p.trim();
const SOURCE_LABEL: Record<string, string> = { slack: "Slack", google: "Google Workspace", github: "GitHub", notion: "Notion", linear: "Linear", jira: "Jira" };
const sourceOf = (e: Entry) => (e.connector_id ? (SOURCE_LABEL[e.connector_id] ?? e.connector_id) : e.source === "agent" ? "Agent" : "Hub");

const RECORD_TYPE: Record<string, ObjectType | undefined> = {
  issue: "task",
  pull_request: "task",
  task: "task",
  document: "document",
  file: "document",
  memory: "document",
  repo: "project",
  project: "project",
};

/**
 * Map one item onto the ontology. Idempotent: re-running it (on re-sync) replaces what this
 * item contributed. Returns the objects it touched, for re-indexing.
 */
export function mapEntry(owner: User, entryId: string): Set<string> {
  const row = db.prepare("SELECT * FROM entries WHERE id = ?").get(entryId);
  if (!row) return new Set();
  const e = toEntry(row as never);
  const refs = ((e.meta as { refs?: ItemRefs }).refs ?? {}) as ItemRefs;
  const touched = new Set<string>();
  db.prepare("DELETE FROM entry_objects WHERE entry_id = ?").run(e.id);
  db.prepare("DELETE FROM links WHERE entry_id = ?").run(e.id);

  const me = syncDirectory(owner);
  const text = `${e.title}\n${e.body ?? ""}`;
  const type = RECORD_TYPE[e.kind];

  // 1. The item itself, when it *is* one of the core objects.
  let record: string | null = null;
  if (type === "project") {
    const name = projectTitle(refs.project ?? e.title);
    record = upsertObject("project", keyOf(name), name, { source: sourceOf(e), url: e.url ?? undefined });
    if (me.team && e.visibility !== "private") link(record, "owned_by", me.team, e.id);
  } else if (type === "task") {
    record = upsertObject("task", `entry:${e.id}`, e.title, {
      status: refs.status,
      due: refs.due,
      source: sourceOf(e),
      url: e.url ?? undefined,
      assignee: refs.assignee === "me" ? owner.name : refs.assignee,
    });
  } else if (type === "document") {
    record = upsertObject("document", `entry:${e.id}`, e.title, {
      author: e.author && !e.author.includes("@") ? e.author : undefined,
      source: sourceOf(e),
      updated: e.occurred_at.slice(0, 10),
      url: e.url ?? undefined,
    });
  }
  if (record) {
    attach(e.id, record, "record");
    touched.add(record);
  }

  const relate = (rel: Relation, target: string) => {
    attach(e.id, target, "mention");
    touched.add(target);
    if (record && (RELATIONS[rel].from as readonly string[]).includes(type!)) link(record, rel, target, e.id);
  };

  // 2. Structured hints from the tool.
  if (refs.project && type !== "project") {
    const name = projectTitle(refs.project);
    const p = upsertObject("project", keyOf(name), name);
    relate("part_of", p);
    if (me.team && e.visibility !== "private") link(p, "owned_by", me.team, e.id);
  }
  if (refs.assignee) relate("assigned_to", refs.assignee === "me" ? me.person : resolvePerson(refs.assignee, owner));
  if (refs.customer) {
    const c = resolveCustomer(refs.customer);
    relate("for_customer", c);
    // Projects this item belongs to are for that customer too.
    if (refs.project) link(upsertObject("project", keyOf(projectTitle(refs.project)), projectTitle(refs.project)), "for_customer", c, e.id);
  }
  for (const p of refs.people ?? []) relate("mentions", resolvePerson(p, owner));
  if (refs.team) {
    const t = upsertObject("team", keyOf(refs.team), refs.team);
    attach(e.id, t, "mention");
    touched.add(t);
  }
  if (type === "document" && e.author && !e.author.includes("@") && !/team$/i.test(e.author)) relate("authored_by", resolvePerson(e.author, owner));

  // 3. Email addresses: colleagues become people; outside domains become customers.
  const ownDomain = owner.email.split("@")[1]?.toLowerCase();
  const emails = new Set([...(refs.emails ?? []), ...(text.match(/[\w.+-]+@[\w-]+\.[\w.-]+/g) ?? [])].map((x) => x.toLowerCase()));
  for (const email of emails) {
    const domain = email.split("@")[1];
    if (!domain || email === owner.email.toLowerCase()) continue;
    if (domain === ownDomain) {
      const colleague = db.prepare("SELECT * FROM users WHERE lower(email) = ?").get(email) as User | undefined;
      relate("mentions", colleague ? syncDirectory(colleague).person : upsertObject("person", `email:${email}`, email.split("@")[0], { email }));
    } else if (!/(gmail|outlook|hotmail|yahoo|icloud|proton)\./.test(domain)) {
      const name = domain.split(".")[0].replace(/^./, (c) => c.toUpperCase());
      const c = resolveCustomer(name, domain);
      relate(record && type !== "project" ? "for_customer" : "mentions", c);
      const person = upsertObject("person", `email:${email}`, email.split("@")[0].replace(/^./, (ch) => ch.toUpperCase()), { email });
      attach(e.id, person, "mention");
      touched.add(person);
    }
  }

  // 4. Names of customers and projects already in Memory, mentioned in the text.
  const known = db.prepare("SELECT id, type, title FROM objects WHERE type IN ('customer','project') AND length(title) >= 4").all() as { id: string; type: ObjectType; title: string }[];
  const lower = text.toLowerCase();
  for (const o of known) {
    if (o.id === record || touched.has(o.id)) continue;
    const t = o.title.toLowerCase();
    const short = t.includes("/") ? t.split("/").pop()! : t;
    const re = new RegExp(`(^|[^a-z0-9])${short.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z0-9]|$)`);
    if (short.length >= 4 && re.test(lower)) relate(o.type === "customer" ? "for_customer" : "mentions", o.id);
  }
  return touched;
}

/** Re-map everything a user owns (after a schema or mapper change). */
export function remapAll(owner: User) {
  const ids = db.prepare("SELECT id FROM entries WHERE owner_id = ?").all(owner.id) as { id: string }[];
  for (const { id } of ids) {
    for (const o of mapEntry(owner, id)) indexObject(o);
    indexEntry(id);
  }
}

/** Drop objects no item supports any more (after a disconnect or a re-sync that removed items). */
export function pruneObjects() {
  db.prepare(
    "DELETE FROM objects WHERE base_visibility IS NULL AND NOT EXISTS (SELECT 1 FROM entry_objects eo WHERE eo.object_id = objects.id)"
  ).run();
  db.prepare(
    `DELETE FROM embeddings WHERE (ref LIKE 'entry:%' AND substr(ref, 7) NOT IN (SELECT id FROM entries))
       OR (ref LIKE 'object:%' AND substr(ref, 8) NOT IN (SELECT id FROM objects))`
  ).run();
}

/* ───────────── vector index ───────────── */

function storeVec(ref: string, model: string, vec: Float32Array, hash: string) {
  db.prepare(
    "INSERT INTO embeddings (ref, model, vec, text_hash) VALUES (?, ?, ?, ?) ON CONFLICT (ref, model) DO UPDATE SET vec = excluded.vec, text_hash = excluded.text_hash, updated_at = datetime('now')"
  ).run(ref, model, toBlob(vec), hash);
}

function index(ref: string, text: string) {
  const hash = textHash(text);
  const cur = db.prepare("SELECT text_hash FROM embeddings WHERE ref = ? AND model = ?").get(ref, LOCAL_MODEL) as { text_hash: string } | undefined;
  if (cur?.text_hash !== hash) storeVec(ref, LOCAL_MODEL, localEmbed(text), hash);
  const remote = remoteModel();
  if (remote) {
    const have = db.prepare("SELECT text_hash FROM embeddings WHERE ref = ? AND model = ?").get(ref, remote.model) as { text_hash: string } | undefined;
    if (have?.text_hash !== hash)
      remote
        .embed([text.slice(0, 8000)])
        .then(([v]) => storeVec(ref, remote.model, v, hash))
        .catch((err) => console.warn(`[memory] ${remote.model} embedding failed, keeping local vector:`, err.message));
  }
}

function entryText(e: { title: string; body: string | null; kind: string; author: string | null }) {
  return [e.kind, e.title, e.body, e.author].filter(Boolean).join("\n");
}

export function indexEntry(id: string) {
  const e = db.prepare("SELECT title, body, kind, author FROM entries WHERE id = ?").get(id) as { title: string; body: string | null; kind: string; author: string | null } | undefined;
  if (e) index(`entry:${id}`, entryText(e));
}

export function indexObject(id: string) {
  const o = db.prepare("SELECT * FROM objects WHERE id = ?").get(id) as ObjectRow | undefined;
  if (!o) return;
  const props = JSON.parse(o.props) as Record<string, string>;
  const related = db
    .prepare(
      `SELECT DISTINCT t.title FROM links l JOIN objects t ON t.id = CASE WHEN l.from_id = ? THEN l.to_id ELSE l.from_id END
       WHERE (l.from_id = ? OR l.to_id = ?) AND l.entry_id IS NULL LIMIT 20`
    )
    .all(id, id, id) as { title: string }[];
  // Only directory facts go into the object's own vector, so it never carries private text.
  index(`object:${id}`, [TYPES[o.type].singular, o.title, ...Object.values(props), ...related.map((r) => r.title)].join("\n"));
}

/* ───────────── reading ───────────── */

export function objectCounts(viewer: User): Record<ObjectType, number> {
  const rows = db.prepare(`SELECT o.type, COUNT(*) AS n FROM objects o WHERE ${OBJECT_VISIBLE} GROUP BY o.type`).all(...vis(viewer)) as { type: ObjectType; n: number }[];
  const out = { project: 0, task: 0, document: 0, person: 0, team: 0, customer: 0 };
  for (const r of rows) out[r.type] = r.n;
  return out;
}

export function listObjects(viewer: User, { type, q, limit = 100 }: { type?: ObjectType; q?: string; limit?: number } = {}): MemoryObject[] {
  const where = [OBJECT_VISIBLE];
  const whereParams: string[] = [...vis(viewer)];
  if (type) {
    where.push("o.type = ?");
    whereParams.push(type);
  }
  if (q) {
    where.push("(o.title LIKE ? OR o.props LIKE ?)");
    whereParams.push(`%${q}%`, `%${q}%`);
  }
  const linkCount = `(SELECT COUNT(*) FROM links l WHERE (l.from_id = o.id OR l.to_id = o.id) AND ${LINK_VISIBLE})`;
  const sourceCount = `(SELECT COUNT(*) FROM entry_objects eo JOIN entries e ON e.id = eo.entry_id WHERE eo.object_id = o.id AND ${ENTRY_VISIBLE})`;
  return (
    db
      .prepare(`SELECT o.*, ${linkCount} AS link_count, ${sourceCount} AS source_count FROM objects o WHERE ${where.join(" AND ")} ORDER BY o.updated_at DESC LIMIT ?`)
      .all(...vis(viewer), ...vis(viewer), ...whereParams, Math.min(Math.max(limit, 1), 500)) as unknown as ObjectRow[]
  ).map(toObject);
}

export interface Related {
  rel: Relation;
  direction: "out" | "in";
  label: string;
  object: MemoryObject;
}

export function getObject(viewer: User, id: string) {
  const row = db.prepare(`SELECT o.* FROM objects o WHERE o.id = ? AND ${OBJECT_VISIBLE}`).get(id, ...vis(viewer)) as ObjectRow | undefined;
  if (!row) return null;
  const object = toObject(row);
  const linkRows = db
    .prepare(
      `SELECT DISTINCT l.rel, CASE WHEN l.from_id = ? THEN 'out' ELSE 'in' END AS direction, o.*
       FROM links l JOIN objects o ON o.id = CASE WHEN l.from_id = ? THEN l.to_id ELSE l.from_id END
       WHERE (l.from_id = ? OR l.to_id = ?) AND ${LINK_VISIBLE} AND ${OBJECT_VISIBLE}`
    )
    .all(id, id, id, id, ...vis(viewer), ...vis(viewer)) as (ObjectRow & { rel: Relation; direction: "out" | "in" })[];
  const seen = new Set<string>();
  const related: Related[] = [];
  for (const r of linkRows) {
    const k = `${r.rel}:${r.direction}:${r.id}`;
    if (seen.has(k)) continue;
    seen.add(k);
    const { rel, direction, ...o } = r;
    related.push({ rel, direction, label: direction === "out" ? RELATIONS[rel].label : RELATIONS[rel].inverse, object: toObject(o as ObjectRow) });
  }
  const items = (
    db
      .prepare(
        `SELECT e.*, u.name AS owner_name, eo.role FROM entry_objects eo JOIN entries e ON e.id = eo.entry_id JOIN users u ON u.id = e.owner_id
         WHERE eo.object_id = ? AND ${ENTRY_VISIBLE} ORDER BY e.occurred_at DESC LIMIT 50`
      )
      .all(id, ...vis(viewer)) as (Record<string, unknown> & { role: string })[]
  ).map((r) => ({ ...toEntry(r as never), role: r.role as "record" | "mention" }));
  return { object, related, sources: items.filter((i) => i.role === "record"), mentions: items.filter((i) => i.role === "mention") };
}

export interface SearchHit {
  kind: "object" | "item";
  id: string;
  type: string;
  title: string;
  snippet: string;
  score: number;
  location?: string;
  url?: string | null;
}

/**
 * Hybrid search: keyword overlap + vector similarity, over objects and items the viewer can read.
 * Brute-force cosine is fine for tens of thousands of rows; past that, move vectors to pgvector.
 */
export async function searchMemory(viewer: User, q: string, { type, limit = 20 }: { type?: ObjectType; limit?: number } = {}): Promise<SearchHit[]> {
  const qt = new Set(tokenize(q));
  if (!qt.size) return [];
  const remote = remoteModel();
  let qRemote: Float32Array | null = null;
  if (remote) qRemote = await remote.embed([q]).then(([v]) => v).catch(() => null);
  const qLocal = localEmbed(q);

  const vecs = new Map<string, Float32Array>();
  const models = qRemote ? [remote!.model, LOCAL_MODEL] : [LOCAL_MODEL];
  for (const m of [...models].reverse())
    for (const r of db.prepare("SELECT ref, vec FROM embeddings WHERE model = ?").all(m) as { ref: string; vec: Uint8Array }[]) vecs.set(r.ref + "|" + m, fromBlob(r.vec));
  const sim = (ref: string) => {
    if (qRemote && vecs.has(ref + "|" + remote!.model)) return cosine(qRemote, vecs.get(ref + "|" + remote!.model)!);
    const v = vecs.get(ref + "|" + LOCAL_MODEL);
    return v ? cosine(qLocal, v) : 0;
  };
  const kw = (text: string) => {
    const t = new Set(tokenize(text));
    let hit = 0;
    for (const w of qt) if (t.has(w)) hit++;
    return hit / qt.size;
  };

  const hits: SearchHit[] = [];
  for (const o of listObjects(viewer, { type, limit: 500 })) {
    const text = `${o.title} ${Object.values(o.props).join(" ")}`;
    const score = 0.55 * sim(`object:${o.id}`) + 0.45 * kw(text) + (o.title.toLowerCase().includes(q.toLowerCase()) ? 0.25 : 0);
    hits.push({ kind: "object", id: o.id, type: o.type, title: o.title, snippet: summarize(o), score });
  }
  if (!type) {
    const items = db
      .prepare(`SELECT e.id, e.kind, e.title, e.body, e.author, e.location, e.url FROM entries e WHERE ${ENTRY_VISIBLE} ORDER BY e.occurred_at DESC LIMIT 2000`)
      .all(...vis(viewer)) as { id: string; kind: string; title: string; body: string | null; author: string | null; location: string; url: string | null }[];
    // Items that *are* an object (an issue → its task) are represented by that object already.
    const recorded = new Set((db.prepare("SELECT entry_id FROM entry_objects WHERE role = 'record'").all() as { entry_id: string }[]).map((r) => r.entry_id));
    for (const e of items) {
      if (recorded.has(e.id)) continue;
      const score = 0.55 * sim(`entry:${e.id}`) + 0.45 * kw(`${e.title} ${e.body ?? ""}`) - 0.05;
      hits.push({ kind: "item", id: e.id, type: e.kind, title: e.title, snippet: (e.body ?? "").slice(0, 160), score, location: e.location, url: e.url });
    }
  }
  return hits
    .filter((h) => h.score > 0.18)
    .sort((a, b) => b.score - a.score)
    .slice(0, Math.min(limit, 50))
    .map((h) => ({ ...h, score: Math.round(h.score * 1000) / 1000 }));
}

export function summarize(o: MemoryObject): string {
  return TYPES[o.type].props
    .map((p) => (o.props[p.key] && p.kind !== "url" ? `${p.label}: ${o.props[p.key]}` : null))
    .filter(Boolean)
    .join(" · ");
}
