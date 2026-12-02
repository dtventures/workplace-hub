import "server-only";
import { randomUUID } from "node:crypto";
import { db } from "./db";
import { slugify } from "./routing";
import { isAdmin, listTeammates, teamOf, teamsOf, toEntry, upsertEntryDetailed, type Entry, type EntryInput, type User } from "./repo";
import type { ItemRefs } from "./connectors/types";
import { getConnector } from "./connectors/registry";
import { OBJECT_TYPES, RELATIONS, TYPES, parseQuarter, quartersIn, type ObjectType, type Relation, type SpaceRef } from "./ontology";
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
  space: string | null;
  created_by?: string | null;
  updated_at: string;
  link_count?: number;
  source_count?: number;
}

type ObjectRow = Omit<MemoryObject, "props"> & { props: string };
const toObject = (r: ObjectRow): MemoryObject => ({ ...r, props: JSON.parse(r.props || "{}") });

const keyOf = (s: string) => slugify(s.replace(/[/.:]+/g, " "), "x");

/* ───────────── visibility ───────────── */

// Group-based access: a person sees items shared with any group they're in, so access follows
// membership. Bind vis(u) after ENTRY_VISIBLE / LINK_VISIBLE and ovis(u) after OBJECT_VISIBLE.
const ENTRY_VISIBLE = "(e.visibility = 'org' OR (e.visibility = 'team' AND e.team IN (SELECT value FROM json_each(?))) OR e.owner_id = ?)";
// An object is visible when it lives in a space you're in, when it's a restricted meeting you
// were in, or when at least one item it came from is visible to you.
const OBJECT_VISIBLE = `(o.base_visibility = 'org'
  OR o.space IN (SELECT value FROM json_each(?))
  OR (o.space = 'attendees' AND EXISTS (SELECT 1 FROM links la JOIN objects pa ON pa.id = la.to_id
      WHERE la.from_id = o.id AND la.rel IN ('attended_by','hosted_by') AND pa.key = ?))
  OR EXISTS (SELECT 1 FROM entry_objects eo JOIN entries e ON e.id = eo.entry_id WHERE eo.object_id = o.id AND ${ENTRY_VISIBLE}))`;
const LINK_VISIBLE = `(l.entry_id IS NULL OR EXISTS (SELECT 1 FROM entries e WHERE e.id = l.entry_id AND ${ENTRY_VISIBLE}))`;
const vis = (u: User) => [JSON.stringify(teamsOf(u)), u.id];
const ovis = (u: User) => [JSON.stringify(spacesOf(u)), `email:${u.email.toLowerCase()}`, ...vis(u)];

/** The spaces a person can read: General, their teamspaces, and their own private space. */
export function spacesOf(u: User): string[] {
  return ["org", `user:${u.id}`, ...teamsOf(u).map((t) => `team:${t}`)];
}

export function canSeeObject(viewer: User, id: string): boolean {
  return Boolean(db.prepare(`SELECT 1 FROM objects o WHERE o.id = ? AND ${OBJECT_VISIBLE}`).get(id, ...ovis(viewer)));
}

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
  if (user.team) team = upsertObject("team", teamOf(user), user.team, {}, "org");
  // People can be in several teams: their home team plus any teamspace they were added to.
  const teams = teamsOf(user).map((slug) => {
    if (slug === teamOf(user) && team) return team;
    const ts = db.prepare("SELECT name FROM teamspaces WHERE slug = ?").get(slug) as { name: string } | undefined;
    const existing = db.prepare("SELECT id FROM objects WHERE type = 'team' AND key = ?").get(slug) as { id: string } | undefined;
    return existing?.id ?? upsertObject("team", slug, ts?.name ?? slug, {}, "org");
  });
  db.prepare(
    `DELETE FROM links WHERE from_id = ? AND rel = 'member_of' AND entry_id IS NULL AND to_id NOT IN (SELECT value FROM json_each(?))`
  ).run(person, JSON.stringify(teams));
  for (const t of teams) link(person, "member_of", t, null);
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
const sourceOf = (e: Entry) =>
  e.connector_id ? (SOURCE_LABEL[e.connector_id] ?? getConnector(e.connector_id)?.name ?? e.connector_id) : e.source === "agent" ? "Agent" : "Hub";

const RECORD_TYPE: Record<string, ObjectType | undefined> = {
  issue: "task",
  pull_request: "task",
  task: "task",
  document: "document",
  file: "document",
  memory: "document",
  repo: "project",
  project: "project",
  event: "meeting",
  meeting: "meeting",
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
  } else if (type === "meeting") {
    // Title + day, so the calendar event, the recording and the notes become one meeting.
    const day = e.occurred_at.slice(0, 10);
    record = upsertObject("meeting", `meet:${day}:${keyOf(e.title.replace(/^(notes|transcript|recording)\s*[:-]\s*/i, ""))}`, e.title.replace(/^(notes|transcript|recording)\s*[:-]\s*/i, ""), {
      date: day,
      time: e.occurred_at.slice(11, 16) || undefined,
      source: sourceOf(e),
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
  // People in a meeting attended it; elsewhere they're mentioned.
  for (const p of refs.people ?? []) relate(type === "meeting" ? "attended_by" : "mentions", resolvePerson(p, owner));
  if (type === "meeting" && e.author && !e.author.includes("@")) relate("hosted_by", resolvePerson(e.author, owner));
  // Quarters named in the text ("ship by Q4 2026") put this in that quarter's plan.
  for (const q of quartersIn(text)) {
    const plan = upsertObject("plan", q.key, q.title, { period: "Quarter", start: q.start, end: q.end });
    relate(type && RELATIONS.in_plan.from.includes(type as never) ? "in_plan" : "mentions", plan);
  }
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
      relate(type === "meeting" ? "attended_by" : "mentions", colleague ? syncDirectory(colleague).person : upsertObject("person", `email:${email}`, email.split("@")[0], { email }));
    } else if (!/(gmail|outlook|hotmail|yahoo|icloud|proton)\./.test(domain)) {
      const name = domain.split(".")[0].replace(/^./, (c) => c.toUpperCase());
      const c = resolveCustomer(name, domain);
      relate(record && type !== "project" ? "for_customer" : "mentions", c);
      const person = upsertObject("person", `email:${email}`, email.split("@")[0].replace(/^./, (ch) => ch.toUpperCase()), { email });
      if (type === "meeting") relate("attended_by", person);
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
    "DELETE FROM objects WHERE base_visibility IS NULL AND space IS NULL AND NOT EXISTS (SELECT 1 FROM entry_objects eo WHERE eo.object_id = objects.id)"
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
  const rows = db.prepare(`SELECT o.type, COUNT(*) AS n FROM objects o WHERE ${OBJECT_VISIBLE} GROUP BY o.type`).all(...ovis(viewer)) as { type: ObjectType; n: number }[];
  const out = Object.fromEntries(OBJECT_TYPES.map((t) => [t, 0])) as Record<ObjectType, number>;
  for (const r of rows) out[r.type] = r.n;
  return out;
}

export function listObjects(viewer: User, { type, q, space, limit = 100 }: { type?: ObjectType; q?: string; space?: string; limit?: number } = {}): MemoryObject[] {
  const where = [OBJECT_VISIBLE];
  const whereParams: string[] = [...ovis(viewer)];
  if (space) {
    // A space holds what was filed there plus what was synced and shared to the same audience.
    where.push(`(o.space = ? OR EXISTS (SELECT 1 FROM entry_objects eo2 JOIN entries e2 ON e2.id = eo2.entry_id WHERE eo2.object_id = o.id AND eo2.role = 'record' AND (
      (? = 'org' AND e2.visibility = 'org') OR (e2.visibility = 'team' AND 'team:' || e2.team = ?) OR (e2.visibility = 'private' AND 'user:' || e2.owner_id = ?))))`);
    whereParams.push(space, space, space, space);
  }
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
  /** Set by hand in the hub (so it can be removed there), not derived from an app. */
  manual: boolean;
}

export function getObject(viewer: User, id: string) {
  const row = db.prepare(`SELECT o.* FROM objects o WHERE o.id = ? AND ${OBJECT_VISIBLE}`).get(id, ...ovis(viewer)) as ObjectRow | undefined;
  if (!row) return null;
  const object = toObject(row);
  const linkRows = db
    .prepare(
      `SELECT DISTINCT l.rel, CASE WHEN l.from_id = ? THEN 'out' ELSE 'in' END AS direction, (l.entry_id IS NULL) AS manual, o.*
       FROM links l JOIN objects o ON o.id = CASE WHEN l.from_id = ? THEN l.to_id ELSE l.from_id END
       WHERE (l.from_id = ? OR l.to_id = ?) AND ${LINK_VISIBLE} AND ${OBJECT_VISIBLE}`
    )
    .all(id, id, id, id, ...vis(viewer), ...ovis(viewer)) as (ObjectRow & { rel: Relation; direction: "out" | "in"; manual: number })[];
  const seen = new Map<string, Related>();
  const related: Related[] = [];
  for (const r of linkRows) {
    const k = `${r.rel}:${r.direction}:${r.id}`;
    const prior = seen.get(k);
    if (prior) {
      prior.manual ||= Boolean(r.manual);
      continue;
    }
    const { rel, direction, manual, ...o } = r;
    const item = { rel, direction, label: direction === "out" ? RELATIONS[rel].label : RELATIONS[rel].inverse, object: toObject(o as ObjectRow), manual: Boolean(manual) };
    seen.set(k, item);
    related.push(item);
  }
  const items = (
    db
      .prepare(
        `SELECT e.*, u.name AS owner_name, eo.role FROM entry_objects eo JOIN entries e ON e.id = eo.entry_id JOIN users u ON u.id = e.owner_id
         WHERE eo.object_id = ? AND ${ENTRY_VISIBLE} ORDER BY e.occurred_at DESC LIMIT 50`
      )
      .all(id, ...vis(viewer)) as (Record<string, unknown> & { role: string })[]
  ).map((r) => ({ ...toEntry(r as never), role: r.role as "record" | "mention" }));
  const byType = Object.fromEntries(OBJECT_TYPES.map((t) => [t, [] as Related[]])) as Record<ObjectType, Related[]>;
  for (const r of related) byType[r.object.type].push(r);
  for (const t of OBJECT_TYPES) byType[t].sort(newestFirst);
  return { object, related, byType, sources: items.filter((i) => i.role === "record"), mentions: items.filter((i) => i.role === "mention") };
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

const dateOf = (o: MemoryObject) => o.props.date ?? o.props.due ?? o.props.updated ?? o.props.start ?? o.updated_at;
const newestFirst = (a: Related, b: Related) => dateOf(b.object).localeCompare(dateOf(a.object));

/* ───────────── building structure in the hub ───────────── */

/** Types people can create by hand (people and teams come from the directory). */
export const CREATABLE: ObjectType[] = ["project", "task", "document", "meeting", "plan", "customer"];

function assertSpace(actor: User, space: string) {
  if (space === "attendees") return;
  if (!spacesOf(actor).includes(space)) throw new Error("You can only file things in a space you're in");
}

/** Create a record directly in Memory, filed in a space that decides who sees it. */
export function createObject(actor: User, input: { type: ObjectType; title: string; space: SpaceRef | string; props?: Record<string, string>; links?: { rel: Relation; to: string }[] }): MemoryObject {
  const title = input.title.trim().slice(0, 200);
  if (!title) throw new Error("Give it a name");
  if (!CREATABLE.includes(input.type)) throw new Error(`${TYPES[input.type]?.label ?? input.type} come from your directory`);
  assertSpace(actor, input.space);
  const quarter = input.type === "plan" ? parseQuarter(title) : null;
  const key = quarter ? quarter.key : input.type === "customer" ? keyOf(title) : `hub:${randomUUID()}`;
  const props = { ...(quarter ? { period: "Quarter", start: quarter.start, end: quarter.end } : {}), ...(input.props ?? {}) };
  const id = upsertObject(input.type, key, quarter?.title ?? title, props);
  db.prepare("UPDATE objects SET space = COALESCE(space, ?), created_by = COALESCE(created_by, ?) WHERE id = ?").run(input.space, actor.id, id);
  // A restricted meeting is always visible to whoever filed it.
  if (input.type === "meeting") link(id, "hosted_by", syncDirectory(actor).person, null);
  for (const l of input.links ?? []) linkObjects(actor, id, l.rel, l.to);
  indexObject(id);
  return getObject(actor, id)!.object;
}

export function updateObject(actor: User, id: string, patch: { title?: string; props?: Record<string, string>; space?: string }) {
  const o = getObject(actor, id)?.object;
  if (!o) throw new Error("Not found");
  const editable = new Set(TYPES[o.type].props.filter((p) => p.editable).map((p) => p.key));
  const props = Object.fromEntries(Object.entries(patch.props ?? {}).filter(([k]) => editable.has(k)).map(([k, v]) => [k, String(v).slice(0, 500)]));
  const merged = { ...o.props, ...props };
  for (const [k, v] of Object.entries(props)) if (!v) delete merged[k];
  const title = patch.title?.trim() ? patch.title.trim().slice(0, 200) : o.title;
  if (patch.space !== undefined && patch.space !== o.space) {
    if (o.created_by !== actor.id && !isAdmin(actor)) throw new Error("Only whoever created this, or an admin, can move it");
    assertSpace(actor, patch.space);
  }
  db.prepare("UPDATE objects SET title = ?, props = ?, space = COALESCE(?, space), updated_at = datetime('now') WHERE id = ?").run(
    title,
    JSON.stringify(merged),
    patch.space ?? null,
    id
  );
  indexObject(id);
}

/**
 * Link two records by hand: a manager, a project's DRI, the plan a task rolls up to. Hand-made
 * links are facts about the two records, readable by anyone who can see both.
 */
export function linkObjects(actor: User, from: string, rel: Relation, to: string) {
  const def = RELATIONS[rel] as (typeof RELATIONS)[Relation] & { editable?: boolean; access?: boolean };
  if (!def?.editable) throw new Error("That relation comes from your apps");
  const a = getObject(actor, from)?.object;
  const b = getObject(actor, to)?.object;
  if (!a || !b) throw new Error("Not found");
  if (!(def.from as readonly string[]).includes(a.type) || !(def.to as readonly string[]).includes(b.type))
    throw new Error(`A ${TYPES[a.type].singular.toLowerCase()} can't be linked to a ${TYPES[b.type].singular.toLowerCase()} that way`);
  if (rel === "reports_to" || rel === "member_of") {
    const self = a.key === `email:${actor.email.toLowerCase()}`;
    if (!isAdmin(actor) && !(self && rel === "reports_to")) throw new Error("Only an admin can change someone's manager or teams");
  }
  if (rel === "reports_to") {
    if (a.id === b.id) throw new Error("Someone can't report to themselves");
    // No cycles: b must not (indirectly) report to a.
    for (let cur: string | undefined = b.id, n = 0; cur && n < 50; n++) {
      if (cur === a.id) throw new Error(`${b.title} already reports to ${a.title}`);
      cur = (db.prepare("SELECT to_id FROM links WHERE from_id = ? AND rel = 'reports_to' AND entry_id IS NULL").get(cur) as { to_id: string } | undefined)?.to_id;
    }
    db.prepare("DELETE FROM links WHERE from_id = ? AND rel = 'reports_to' AND entry_id IS NULL").run(a.id);
  }
  if (rel === "dri") db.prepare("DELETE FROM links WHERE from_id = ? AND rel = 'dri' AND entry_id IS NULL").run(a.id);
  if (rel === "member_of") {
    // Joining a team is access: the person now sees everything shared with it.
    const u = db.prepare("SELECT * FROM users WHERE lower(email) = ?").get(a.key.replace(/^email:/, "")) as User | undefined;
    if (u && b.key !== teamOf(u)) db.prepare("INSERT OR IGNORE INTO team_members (user_id, team, added_by) VALUES (?, ?, ?)").run(u.id, b.key, actor.id);
  }
  link(a.id, rel, b.id, null);
  indexObject(a.id);
  indexObject(b.id);
}

export function unlinkObjects(actor: User, from: string, rel: Relation, to: string) {
  const def = RELATIONS[rel] as { editable?: boolean };
  if (!def?.editable) throw new Error("That relation comes from your apps");
  const a = getObject(actor, from)?.object;
  if (!a || !getObject(actor, to)) throw new Error("Not found");
  if ((rel === "reports_to" || rel === "member_of") && !isAdmin(actor) && !(rel === "reports_to" && a.key === `email:${actor.email.toLowerCase()}`))
    throw new Error("Only an admin can change someone's manager or teams");
  if (rel === "member_of") {
    const team = db.prepare("SELECT key FROM objects WHERE id = ?").get(to) as { key: string };
    const u = db.prepare("SELECT * FROM users WHERE lower(email) = ?").get(a.key.replace(/^email:/, "")) as User | undefined;
    if (u) {
      if (team.key === teamOf(u)) throw new Error("That's their home team. Change it in their profile.");
      db.prepare("DELETE FROM team_members WHERE user_id = ? AND team = ?").run(u.id, team.key);
    }
  }
  db.prepare("DELETE FROM links WHERE from_id = ? AND rel = ? AND to_id = ? AND entry_id IS NULL").run(from, rel, to);
}

/* ───────────── navigation for agents ───────────── */

/** Find a record by id, or by name ("Q4 2026", "Atlas launch"), preferring plans and projects. */
export function resolveObject(viewer: User, ref: string, type?: ObjectType): MemoryObject | null {
  const byId = getObject(viewer, ref);
  if (byId) return byId.object;
  const q = parseQuarter(ref);
  if (q && (!type || type === "plan")) {
    const p = db.prepare("SELECT id FROM objects WHERE type = 'plan' AND key = ?").get(q.key) as { id: string } | undefined;
    if (p && getObject(viewer, p.id)) return getObject(viewer, p.id)!.object;
  }
  const rank: Record<string, number> = { plan: 0, project: 1, customer: 2, team: 3, person: 4, meeting: 5, document: 6, task: 7 };
  const all = listObjects(viewer, { type, q: ref, limit: 50 }).filter((o) => o.title.toLowerCase().includes(ref.toLowerCase()));
  all.sort((a, b) => Number(b.title.toLowerCase() === ref.toLowerCase()) - Number(a.title.toLowerCase() === ref.toLowerCase()) || rank[a.type] - rank[b.type]);
  return all[0] ?? null;
}

/**
 * One call from a record to everything linked to it, grouped by type and newest first.
 * depth 2 also follows the record's projects (and a plan's projects) one more step, so
 * "Q4 2026" returns the meetings, docs and tasks of every project in that quarter.
 */
export function navigate(viewer: User, ref: string, { types, depth = 1, limit = 25 }: { types?: ObjectType[]; depth?: 1 | 2; limit?: number } = {}) {
  const root = resolveObject(viewer, ref);
  if (!root) return null;
  const data = getObject(viewer, root.id)!;
  const want = new Set(types?.length ? types : OBJECT_TYPES);
  const out = new Map<string, { object: MemoryObject; via: string[] }>();
  const add = (o: MemoryObject, via: string) => {
    if (o.id === root.id || !want.has(o.type)) return;
    const cur = out.get(o.id);
    if (cur) cur.via.includes(via) || cur.via.push(via);
    else out.set(o.id, { object: o, via: [via] });
  };
  for (const r of data.related) add(r.object, `${r.label}`);
  if (depth === 2)
    for (const r of data.related.filter((x) => x.object.type === "project" || x.object.type === "plan")) {
      const next = getObject(viewer, r.object.id);
      for (const r2 of next?.related ?? []) add(r2.object, `via ${r.object.title}`);
    }
  const grouped = Object.fromEntries(
    [...want].map((t) => [
      t,
      [...out.values()]
        .filter((x) => x.object.type === t)
        .sort((a, b) => dateOf(b.object).localeCompare(dateOf(a.object)))
        .slice(0, limit)
        .map(({ object, via }) => ({ id: object.id, title: object.title, props: object.props, via })),
    ])
  );
  return {
    object: { id: root.id, type: root.type, title: root.title, props: root.props },
    related: grouped,
    sources: data.sources.slice(0, 5).map((e) => ({ id: e.id, title: e.title, body: e.body?.slice(0, 4000) ?? null, url: e.url, at: e.occurred_at })),
  };
}

/* ───────────── people: org chart ───────────── */

export interface OrgNode {
  id: string;
  title: string;
  role?: string;
  reports: OrgNode[];
}

/** Everyone you can see, arranged by who they report to. */
export function orgChart(viewer: User): OrgNode[] {
  const people = listObjects(viewer, { type: "person", limit: 500 }).filter((p) => p.base_visibility === "org");
  const ids = new Set(people.map((p) => p.id));
  const edges = db.prepare("SELECT from_id, to_id FROM links WHERE rel = 'reports_to' AND entry_id IS NULL").all() as { from_id: string; to_id: string }[];
  const managerOf = new Map(edges.filter((e) => ids.has(e.from_id) && ids.has(e.to_id)).map((e) => [e.from_id, e.to_id]));
  const nodes = new Map(people.map((p) => [p.id, { id: p.id, title: p.title, role: p.props.role, reports: [] as OrgNode[] }]));
  const roots: OrgNode[] = [];
  for (const p of people) {
    const m = managerOf.get(p.id);
    if (m && nodes.has(m)) nodes.get(m)!.reports.push(nodes.get(p.id)!);
    else roots.push(nodes.get(p.id)!);
  }
  const sort = (xs: OrgNode[]) => {
    xs.sort((a, b) => b.reports.length - a.reports.length || a.title.localeCompare(b.title));
    xs.forEach((x) => sort(x.reports));
  };
  sort(roots);
  return roots;
}

/* ───────────── teamspaces (groups) ───────────── */

export interface Space {
  id: string;
  name: string;
  kind: "org" | "team" | "user";
  description: string;
  members: number;
}

export function listSpaces(viewer: User): Space[] {
  const total = (db.prepare("SELECT COUNT(*) AS n FROM users").get() as { n: number }).n;
  const teams = teamsOf(viewer)
    .filter(Boolean)
    .map((slug) => {
      const ts = db.prepare("SELECT name, description FROM teamspaces WHERE slug = ?").get(slug) as { name: string; description: string | null } | undefined;
      const home = db.prepare("SELECT team FROM users WHERE team IS NOT NULL").all() as { team: string }[];
      const name = ts?.name ?? (home.find((h) => teamOf(h) === slug)?.team || slug);
      return { id: `team:${slug}`, name, kind: "team" as const, description: ts?.description || `Shared with everyone in ${name}`, members: spaceMembers(`team:${slug}`).length };
    });
  return [
    { id: "org", name: "General", kind: "org", description: "Shared with everyone in the company", members: total },
    ...teams,
    { id: `user:${viewer.id}`, name: "Private", kind: "user", description: "Only you (and agents acting for you)", members: 1 },
  ];
}

export function spaceMembers(space: string): { id: string; name: string; email: string; home: boolean }[] {
  if (!space.startsWith("team:")) return [];
  const slug = space.slice(5);
  const users = db.prepare("SELECT id, name, email, team FROM users ORDER BY name").all() as { id: string; name: string; email: string; team: string | null }[];
  const extra = new Set((db.prepare("SELECT user_id FROM team_members WHERE team = ?").all(slug) as { user_id: string }[]).map((r) => r.user_id));
  return users.filter((u) => teamOf(u) === slug || extra.has(u.id)).map((u) => ({ id: u.id, name: u.name, email: u.email, home: teamOf(u) === slug }));
}

/** A group anyone can be added to: a cross-team teamspace (Leadership, People Ops, Launch). */
export function createTeamspace(actor: User, name: string, description?: string): string {
  if (!isAdmin(actor)) throw new Error("Only an admin can create a teamspace");
  const slug = keyOf(name);
  if (!slug || slug === "x") throw new Error("Give it a name");
  db.prepare("INSERT OR IGNORE INTO teamspaces (slug, name, description, created_by) VALUES (?, ?, ?, ?)").run(slug, name.trim(), description?.trim() || null, actor.id);
  db.prepare("INSERT OR IGNORE INTO team_members (user_id, team, added_by) VALUES (?, ?, ?)").run(actor.id, slug, actor.id);
  upsertObject("team", slug, name.trim(), {}, "org");
  syncDirectory(actor);
  return slug;
}

/** Adding someone to a group shares everything in it with them, now and later. */
export function setSpaceMember(actor: User, space: string, userId: string, member: boolean) {
  if (!isAdmin(actor)) throw new Error("Only an admin can change who's in a teamspace");
  if (!space.startsWith("team:")) throw new Error("Only teamspaces have members");
  const slug = space.slice(5);
  const u = db.prepare("SELECT * FROM users WHERE id = ?").get(userId) as User | undefined;
  if (!u) throw new Error("No such person");
  if (teamOf(u) === slug) throw new Error("That's their home team. Change it in their profile.");
  if (member) db.prepare("INSERT OR IGNORE INTO team_members (user_id, team, added_by) VALUES (?, ?, ?)").run(u.id, slug, actor.id);
  else db.prepare("DELETE FROM team_members WHERE user_id = ? AND team = ?").run(u.id, slug);
  syncDirectory(u);
}

/** Every group in the company (home teams and teamspaces), for sharing pickers. */
export function allGroups(): { id: string; name: string }[] {
  const out = new Map<string, string>();
  for (const u of db.prepare("SELECT DISTINCT team FROM users WHERE team IS NOT NULL AND team != ''").all() as { team: string }[]) out.set(teamOf(u), u.team);
  for (const t of db.prepare("SELECT slug, name FROM teamspaces").all() as { slug: string; name: string }[]) out.set(t.slug, t.name);
  return [...out].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
}
