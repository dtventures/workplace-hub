import "server-only";
import { randomUUID } from "node:crypto";
import { db } from "./db";
import { getUser, isAdmin, recordEvent, teamOf, toEntry, type Entry, type User } from "./repo";
import { audit, type Via } from "./audit";
import { editEntryBody, getEntryFor } from "./memory";
import { cosine, fromBlob, LOCAL_MODEL } from "./embeddings";

/**
 * Keeping docs current. When a new item says a fact changed ("deploys now go through make ship
 * instead of make deploy"), find documents that still state the old fact and draft a fix. The
 * doc's owner approves it in one click; approving edits the doc in Memory and keeps a version.
 *
 * Two detectors:
 *   rules   always on: phrasings like "X instead of Y", "moved from Y to X", "Y was replaced by X".
 *   claude  when ANTHROPIC_API_KEY is set: reads the new item next to related docs and proposes
 *           exact text replacements, so it also catches changes nobody phrased as a rule.
 *
 * Permissions: a fix is only drafted when the doc's owner can read the evidence and the
 * evidence's author can read the doc, so a suggestion never leaks a private item.
 */

export const DOC_KINDS = ["document", "file", "memory"];

export interface Change {
  from: string;
  to: string;
}

const STOP =
  "and|but|so|for|from|to|in|on|at|now|please|starting|since|as|because|which|when|until|by|the|is|are|was|were|it|last|next|this|today|tomorrow|yesterday|effective|going|already|soon|instead|too|also|everywhere|anymore";
const OPERAND = String.raw`(\x60[^\x60\n]{1,60}\x60|[#@]?[A-Za-z0-9][\w./:@-]*(?:\s+(?!(?:${STOP})\b)[a-z0-9][\w./:@-]*){0,2})`;
const LEAD = String.raw`(\x60[^\x60\n]{1,60}\x60|[#@]?[A-Za-z0-9][\w./:@-]*(?:\s+[a-z0-9][\w./:@-]*){0,2}?)`;

const PATTERNS: { re: RegExp; order: "to-from" | "from-to" }[] = [
  { re: new RegExp(String.raw`\b(?:use|uses|using|go(?:es)? through|run(?:s)?|is|are|live(?:s)? in|happen(?:s)? in|point(?:s)? to)\s+${LEAD}\s+instead of\s+${OPERAND}`, "gi"), order: "to-from" },
  { re: new RegExp(String.raw`\b(?:moved|migrated|switched|changed|renamed|moving|migrating|switching)\s+(?:[\w-]+\s+){0,3}?from\s+${LEAD}\s+to\s+${OPERAND}`, "gi"), order: "from-to" },
  { re: new RegExp(String.raw`${LEAD}\s+(?:has been|was|is being|got)\s+(?:replaced|superseded)\s+by\s+${OPERAND}`, "gi"), order: "from-to" },
  { re: new RegExp(String.raw`${LEAD}\s+(?:has been|was|is)\s+renamed\s+(?:to\s+)?${OPERAND}`, "gi"), order: "from-to" },
  { re: new RegExp(String.raw`${LEAD}\s+is deprecated[,;:.]?\s+use\s+${OPERAND}`, "gi"), order: "from-to" },
];

const clean = (s: string) => s.replace(/^\x60|\x60$/g, "").replace(/[.,;:!?)]+$/, "").trim();

/** Fact changes stated in a piece of text. */
export function extractChanges(text: string): Change[] {
  const out: Change[] = [];
  for (const { re, order } of PATTERNS)
    for (const m of text.matchAll(re)) {
      const [a, b] = [clean(m[1]), clean(m[2])];
      const [to, from] = order === "to-from" ? [a, b] : [b, a];
      if (from && to && from.toLowerCase() !== to.toLowerCase() && from.length >= 2 && !out.some((c) => c.from === from)) out.push({ from, to });
    }
  return out;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Lines of `body` that still state `change.from`, with the fixed line. */
export function draftFixes(body: string, change: Change): { old_text: string; new_text: string }[] {
  const re = new RegExp(`(?<![\\w-])${escape(change.from)}(?![\\w-])`, "gi");
  const fixes: { old_text: string; new_text: string }[] = [];
  for (const line of body.split("\n")) {
    if (!re.test(line)) continue;
    re.lastIndex = 0;
    if (line.toLowerCase().includes(change.to.toLowerCase())) continue;
    fixes.push({ old_text: line, new_text: line.replace(re, change.to) });
  }
  return fixes;
}

/* ───────────── who may see what ───────────── */

const canRead = (u: User, e: Pick<Entry, "visibility" | "team" | "owner_id">) =>
  e.visibility === "org" || (e.visibility === "team" && e.team === teamOf(u)) || e.owner_id === u.id;

function loadEntry(id: string): Entry | undefined {
  const r = db.prepare("SELECT * FROM entries WHERE id = ?").get(id);
  return r ? toEntry(r as never) : undefined;
}

/* ───────────── detection ───────────── */

function propose(doc: Entry, evidence: Entry, fix: { old_text: string; new_text: string }, reason: string, detector: "rules" | "claude") {
  if (doc.id === evidence.id || !doc.body?.includes(fix.old_text) || fix.old_text === fix.new_text) return false;
  const owner = getUser(doc.owner_id);
  const author = getUser(evidence.owner_id);
  if (!owner || !author || !canRead(owner, evidence) || !canRead(author, doc)) return false;
  const res = db
    .prepare(
      `INSERT OR IGNORE INTO doc_updates (id, entry_id, evidence_entry_id, owner_id, old_text, new_text, reason, detector) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(randomUUID(), doc.id, evidence.id, owner.id, fix.old_text, fix.new_text, reason, detector);
  if (res.changes) {
    recordEvent(owner, "doc.update_suggested", { title: doc.title, doc: doc.id });
    audit(null, "system", "doc.update_suggested", doc.id, { detector, evidence: evidence.id });
  }
  return Boolean(res.changes);
}

const reasonFor = (c: Change, e: Entry) =>
  `${e.author ? `${e.author} said` : "A newer item says"} "${c.to}" replaced "${c.from}"${e.title ? ` (${e.title})` : ""}.`;

/** Check a freshly saved item: as evidence against older docs, or as a doc against newer evidence. */
export function checkFreshness(entryId: string): number {
  const e = loadEntry(entryId);
  if (!e) return 0;
  let n = 0;
  if (DOC_KINDS.includes(e.kind) && e.body) {
    const recent = db
      .prepare(`SELECT * FROM entries WHERE id != ? AND occurred_at >= ? ORDER BY occurred_at DESC LIMIT 500`)
      .all(e.id, e.occurred_at) as never[];
    for (const r of recent) {
      const ev = toEntry(r);
      for (const c of extractChanges(`${ev.title}\n${ev.body ?? ""}`))
        for (const fix of draftFixes(e.body, c)) n += Number(propose(e, ev, fix, reasonFor(c, ev), "rules"));
    }
  } else {
    const changes = extractChanges(`${e.title}\n${e.body ?? ""}`);
    if (changes.length) {
      const docs = db
        .prepare(`SELECT * FROM entries WHERE kind IN (${DOC_KINDS.map(() => "?").join(",")}) AND body IS NOT NULL AND occurred_at <= ?`)
        .all(...DOC_KINDS, e.occurred_at) as never[];
      for (const r of docs) {
        const d = toEntry(r);
        for (const c of changes) for (const fix of draftFixes(d.body!, c)) n += Number(propose(d, e, fix, reasonFor(c, e), "rules"));
      }
    }
  }
  if (process.env.ANTHROPIC_API_KEY && !DOC_KINDS.includes(e.kind) && (e.body?.length ?? 0) > 20)
    void claudeCheck(e).catch((err) => console.warn("[freshness] Claude check failed:", err instanceof Error ? err.message : err));
  return n;
}

/** Re-check every item. Used after the first sync, when docs and the news about them arrive together. */
export function scanAll(): number {
  const ids = db.prepare("SELECT id FROM entries WHERE kind NOT IN ('document','file','memory') AND body IS NOT NULL ORDER BY occurred_at DESC LIMIT 2000").all() as { id: string }[];
  let n = 0;
  for (const { id } of ids) {
    const e = loadEntry(id)!;
    const changes = extractChanges(`${e.title}\n${e.body ?? ""}`);
    if (!changes.length) continue;
    const docs = db.prepare(`SELECT * FROM entries WHERE kind IN ('document','file','memory') AND body IS NOT NULL AND occurred_at <= ?`).all(e.occurred_at) as never[];
    for (const r of docs) {
      const d = toEntry(r);
      for (const c of changes) for (const fix of draftFixes(d.body!, c)) n += Number(propose(d, e, fix, reasonFor(c, e), "rules"));
    }
  }
  return n;
}

/* ───────────── Claude detector ───────────── */

/** Docs most related to an item: ones that share an object with it, then nearest by vector. */
function relatedDocs(e: Entry, limit = 3): Entry[] {
  const shared = db
    .prepare(
      `SELECT DISTINCT d.* FROM entry_objects a JOIN entry_objects b ON b.object_id = a.object_id JOIN entries d ON d.id = b.entry_id
       WHERE a.entry_id = ? AND d.id != ? AND d.kind IN ('document','file','memory') AND d.body IS NOT NULL LIMIT ?`
    )
    .all(e.id, e.id, limit) as never[];
  const out = shared.map((r) => toEntry(r));
  if (out.length >= limit) return out;
  const q = db.prepare("SELECT vec FROM embeddings WHERE ref = ? AND model = ?").get(`entry:${e.id}`, LOCAL_MODEL) as { vec: Uint8Array } | undefined;
  if (!q) return out;
  const qv = fromBlob(q.vec);
  const scored = (
    db
      .prepare(
        `SELECT d.*, v.vec AS _vec FROM entries d JOIN embeddings v ON v.ref = 'entry:' || d.id AND v.model = ?
         WHERE d.kind IN ('document','file','memory') AND d.body IS NOT NULL AND d.id != ?`
      )
      .all(LOCAL_MODEL, e.id) as (Record<string, unknown> & { _vec: Uint8Array })[]
  )
    .map((r) => ({ e: toEntry(r as never), s: cosine(qv, fromBlob(r._vec)) }))
    .filter((x) => x.s > 0.2 && !out.some((o) => o.id === x.e.id))
    .sort((a, b) => b.s - a.s);
  return [...out, ...scored.slice(0, limit - out.length).map((x) => x.e)];
}

const SCHEMA = {
  type: "object",
  properties: {
    updates: {
      type: "array",
      items: {
        type: "object",
        properties: {
          doc_index: { type: "integer", description: "Index of the document in the list" },
          old_text: { type: "string", description: "An exact line copied from that document that is now wrong" },
          new_text: { type: "string", description: "The corrected line" },
          reason: { type: "string", description: "One sentence on what changed, citing the new item" },
        },
        required: ["doc_index", "old_text", "new_text", "reason"],
        additionalProperties: false,
      },
    },
  },
  required: ["updates"],
  additionalProperties: false,
} as const;

async function claudeCheck(e: Entry) {
  const author = getUser(e.owner_id);
  const docs = relatedDocs(e).filter((d) => author && canRead(author, d));
  if (!docs.length) return;
  const { default: Anthropic } = await import("@anthropic-ai/sdk");
  const client = new Anthropic();
  const res = await client.beta.messages.create({
    model: process.env.FRESHNESS_MODEL || "claude-opus-5-5",
    max_tokens: 16000,
    // Server-side fallbacks: if the model declines, the API retries on its recommended fallback.
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA } },
    system:
      "You keep a company's documents current. Given a new item and some documents, find lines in the documents that the new item shows are now wrong. Only report a line when the new item clearly states a change. Copy old_text exactly from the document. Return an empty list when nothing is outdated.",
    messages: [
      {
        role: "user",
        content: `New item (${e.kind}, ${e.occurred_at}${e.author ? `, from ${e.author}` : ""}):\n${e.title}\n${e.body}\n\n${docs
          .map((d, i) => `<document index="${i}" title="${d.title.replace(/"/g, "'")}">\n${d.body}\n</document>`)
          .join("\n\n")}`,
      },
    ],
  });
  if (res.stop_reason === "refusal") return;
  const text = res.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
  const parsed = JSON.parse(text) as { updates: { doc_index: number; old_text: string; new_text: string; reason: string }[] };
  for (const u of parsed.updates ?? []) {
    const d = docs[u.doc_index];
    if (d) propose(d, e, { old_text: u.old_text, new_text: u.new_text }, u.reason, "claude");
  }
}

/* ───────────── review ───────────── */

export interface DocUpdate {
  id: string;
  entry_id: string;
  doc_title: string;
  owner_id: string;
  owner_name: string;
  old_text: string;
  new_text: string;
  reason: string;
  detector: string;
  status: "pending" | "approved" | "dismissed";
  evidence: { id: string; title: string; author: string | null; url: string | null } | null;
  object_id: string | null;
  created_at: string;
}

export function listDocUpdates(viewer: User, { entryId, status = "pending", mine }: { entryId?: string; status?: DocUpdate["status"]; mine?: boolean } = {}): DocUpdate[] {
  const rows = db
    .prepare(
      `SELECT d.*, e.title AS doc_title, e.visibility, e.team, e.owner_id AS doc_owner, u.name AS owner_name,
         (SELECT object_id FROM entry_objects eo WHERE eo.entry_id = d.entry_id AND eo.role = 'record' LIMIT 1) AS object_id
       FROM doc_updates d JOIN entries e ON e.id = d.entry_id JOIN users u ON u.id = d.owner_id
       WHERE d.status = ? ${entryId ? "AND d.entry_id = ?" : ""} ${mine ? "AND d.owner_id = ?" : ""}
       ORDER BY d.created_at DESC LIMIT 100`
    )
    .all(...([status, entryId, mine ? viewer.id : undefined].filter((x) => x !== undefined) as string[])) as (Record<string, string>)[];
  return rows
    .filter((r) => canRead(viewer, { visibility: r.visibility as Entry["visibility"], team: r.team, owner_id: r.doc_owner }))
    .map((r) => {
      const ev = r.evidence_entry_id ? getEntryFor(viewer, r.evidence_entry_id) : undefined;
      return {
        id: r.id,
        entry_id: r.entry_id,
        doc_title: r.doc_title,
        owner_id: r.owner_id,
        owner_name: r.owner_name,
        old_text: r.old_text,
        new_text: r.new_text,
        reason: ev ? r.reason : "A newer item you can't see says this changed.",
        detector: r.detector,
        status: r.status as DocUpdate["status"],
        evidence: ev ? { id: ev.id, title: ev.title, author: ev.author, url: ev.url } : null,
        object_id: r.object_id,
        created_at: r.created_at,
      };
    });
}

export function decideDocUpdate(actor: User, id: string, decision: "approve" | "dismiss", via: Via = "web") {
  const u = db.prepare("SELECT * FROM doc_updates WHERE id = ?").get(id) as Record<string, string> | undefined;
  if (!u || u.status !== "pending") throw new Error("Suggestion not found");
  if (u.owner_id !== actor.id && !isAdmin(actor)) throw new Error("Only the doc's owner or an admin can decide");
  const doc = loadEntry(u.entry_id)!;
  let status: "approved" | "dismissed" = decision === "approve" ? "approved" : "dismissed";
  if (status === "approved") {
    if (!doc.body?.includes(u.old_text)) status = "dismissed";
    else editEntryBody(actor, doc.id, doc.body.replace(u.old_text, u.new_text), "approved_update", u.reason);
  }
  db.prepare("UPDATE doc_updates SET status = ?, decided_by = ?, decided_at = datetime('now') WHERE id = ?").run(status, actor.id, id);
  audit(actor, via, status === "approved" ? "doc.update_approved" : "doc.update_dismissed", doc.id, { title: doc.title, old: u.old_text, new: u.new_text });
  if (status === "approved") recordEvent(actor, "doc.updated", { title: doc.title, doc: doc.id });
  return status;
}
