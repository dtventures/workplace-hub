import "server-only";
import { randomUUID } from "node:crypto";
import { db } from "./db";
import { isAdmin, teamsOf, type User } from "./repo";
import { COLLECTION_TEMPLATES, type Column, type ColumnKind } from "./ontology";
import { getObject, spacesOf } from "./memory";
import { diffLines, diffStats, type DiffLine } from "./diff";
import { slugify } from "./routing";

/**
 * Small databases inside any record (a draft tracker inside a project) or a teamspace. Each one
 * has typed columns, so people and agents can sort, filter and compare rows instead of reading
 * loose pages. Access: you see a table when you can see the record (or space) it lives in.
 * Columns can be limited to groups, and a table can show each person only the rows they wrote.
 */

export interface Collection {
  id: string;
  parent_id: string | null;
  space: string | null;
  title: string;
  template: string;
  columns: Column[];
  row_access: "all" | "author";
  created_by: string | null;
  created_at: string;
  updated_at: string;
  row_count?: number;
}
export interface Row {
  id: string;
  seq: number;
  cells: Record<string, string>;
  created_by: string | null;
  created_by_name: string | null;
  created_at: string;
  updated_at: string;
}

type CollectionRow = Omit<Collection, "columns"> & { columns: string };
const toCollection = (r: CollectionRow): Collection => ({ ...r, columns: JSON.parse(r.columns) });

function canSee(viewer: User, c: Pick<Collection, "parent_id" | "space">) {
  if (c.parent_id) return Boolean(getObject(viewer, c.parent_id));
  return Boolean(c.space && spacesOf(viewer).includes(c.space));
}
export const canManage = (viewer: User, c: Pick<Collection, "created_by">) => c.created_by === viewer.id || isAdmin(viewer);
/** Columns this viewer may read: no readers listed, or they're in one of the groups (admins see all). */
const readable = (viewer: User, cols: Column[]) => {
  const mine = new Set(teamsOf(viewer));
  return cols.filter((c) => !c.readers?.length || isAdmin(viewer) || c.readers.some((g) => mine.has(g)));
};

export function createCollection(actor: User, input: { parentId?: string; space?: string; template?: string; title?: string; rowAccess?: "all" | "author" }): Collection {
  const tpl = COLLECTION_TEMPLATES[input.template ?? "blank"] ?? COLLECTION_TEMPLATES.blank;
  if (input.parentId && !getObject(actor, input.parentId)) throw new Error("Not found");
  if (!input.parentId && !(input.space && spacesOf(actor).includes(input.space))) throw new Error("Pick a record or a space you're in");
  const id = randomUUID();
  db.prepare("INSERT INTO collections (id, parent_id, space, title, template, columns, row_access, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").run(
    id,
    input.parentId ?? null,
    input.parentId ? null : input.space!,
    (input.title?.trim() || tpl.title).slice(0, 120),
    input.template ?? "blank",
    JSON.stringify(tpl.columns),
    input.rowAccess ?? "all",
    actor.id
  );
  return getCollection(actor, id)!.collection;
}

export function listCollections(viewer: User, where: { parentId?: string; space?: string }): Collection[] {
  const rows = (
    where.parentId
      ? db.prepare("SELECT c.*, (SELECT COUNT(*) FROM collection_rows r WHERE r.collection_id = c.id) AS row_count FROM collections c WHERE parent_id = ? ORDER BY created_at").all(where.parentId)
      : db.prepare("SELECT c.*, (SELECT COUNT(*) FROM collection_rows r WHERE r.collection_id = c.id) AS row_count FROM collections c WHERE parent_id IS NULL AND space = ? ORDER BY created_at").all(where.space ?? "")
  ) as unknown as CollectionRow[];
  return rows.map(toCollection).filter((c) => canSee(viewer, c));
}

export function getCollection(viewer: User, id: string) {
  const r = db.prepare("SELECT * FROM collections WHERE id = ?").get(id) as CollectionRow | undefined;
  if (!r) return null;
  const c = toCollection(r);
  if (!canSee(viewer, c)) return null;
  const columns = readable(viewer, c.columns);
  const keys = new Set(columns.map((x) => x.key));
  const all = db
    .prepare(
      `SELECT r.id, r.seq, r.cells, r.created_by, u.name AS created_by_name, r.created_at, r.updated_at
       FROM collection_rows r LEFT JOIN users u ON u.id = r.created_by WHERE r.collection_id = ? ORDER BY r.seq`
    )
    .all(id) as unknown as (Omit<Row, "cells"> & { cells: string })[];
  const rows: Row[] = all
    .filter((row) => c.row_access === "all" || row.created_by === viewer.id || canManage(viewer, c))
    .map((row) => {
      const cells = JSON.parse(row.cells) as Record<string, string>;
      return { ...row, cells: Object.fromEntries(Object.entries(cells).filter(([k]) => keys.has(k))) };
    });
  const hidden = c.columns.length - columns.length;
  const parent = c.parent_id ? getObject(viewer, c.parent_id)?.object : undefined;
  return {
    collection: { ...c, columns, row_count: rows.length },
    rows,
    hidden_columns: hidden,
    hidden_rows: all.length - rows.length,
    parent: parent ? { id: parent.id, type: parent.type, title: parent.title } : null,
    can_manage: canManage(viewer, c),
  };
}

function editable(viewer: User, id: string) {
  const data = getCollection(viewer, id);
  if (!data) throw new Error("Not found");
  return data;
}

/** Add a row. Auto columns (version number, created, author) fill themselves in. */
export function addRow(actor: User, id: string, cells: Record<string, string> = {}): Row {
  const { collection: c } = editable(actor, id);
  const full = toCollection(db.prepare("SELECT * FROM collections WHERE id = ?").get(id) as CollectionRow);
  const seq = ((db.prepare("SELECT MAX(seq) AS n FROM collection_rows WHERE collection_id = ?").get(id) as { n: number | null }).n ?? 0) + 1;
  const writable = new Set(c.columns.map((x) => x.key));
  const out: Record<string, string> = {};
  for (const col of full.columns) {
    if (col.kind === "autonumber") out[col.key] = String(seq);
    else if (col.kind === "created") out[col.key] = new Date().toISOString();
    else if (col.kind === "created_by") out[col.key] = actor.name;
    else if (cells[col.key] != null && writable.has(col.key)) out[col.key] = clean(col.kind, cells[col.key]);
  }
  const rowId = randomUUID();
  db.prepare("INSERT INTO collection_rows (id, collection_id, seq, cells, created_by) VALUES (?, ?, ?, ?, ?)").run(rowId, id, seq, JSON.stringify(out), actor.id);
  db.prepare("UPDATE collections SET updated_at = datetime('now') WHERE id = ?").run(id);
  return getCollection(actor, id)!.rows.find((r) => r.id === rowId)!;
}

const AUTO: ColumnKind[] = ["autonumber", "created", "created_by"];
function clean(kind: ColumnKind, v: string) {
  const s = String(v ?? "").slice(0, kind === "longtext" ? 200_000 : 2000);
  if (kind === "checkbox") return s === "true" || s === "1" || s === "on" ? "true" : "";
  if (kind === "number") return s.trim() && !Number.isNaN(Number(s)) ? String(Number(s)) : "";
  return s;
}

export function updateRow(actor: User, id: string, rowId: string, cells: Record<string, string>) {
  const { collection: c, rows } = editable(actor, id);
  const row = rows.find((r) => r.id === rowId);
  if (!row) throw new Error("Row not found");
  const stored = JSON.parse((db.prepare("SELECT cells FROM collection_rows WHERE id = ?").get(rowId) as { cells: string }).cells);
  for (const col of c.columns) if (!AUTO.includes(col.kind) && cells[col.key] !== undefined) stored[col.key] = clean(col.kind, cells[col.key]);
  db.prepare("UPDATE collection_rows SET cells = ?, updated_at = datetime('now') WHERE id = ?").run(JSON.stringify(stored), rowId);
  db.prepare("UPDATE collections SET updated_at = datetime('now') WHERE id = ?").run(id);
}

export function deleteRow(actor: User, id: string, rowId: string) {
  const { collection: c, rows } = editable(actor, id);
  const row = rows.find((r) => r.id === rowId);
  if (!row) throw new Error("Row not found");
  if (row.created_by !== actor.id && !canManage(actor, c)) throw new Error("Only whoever added this row can delete it");
  db.prepare("DELETE FROM collection_rows WHERE id = ?").run(rowId);
}

/** Add a column, or change who can read one (column-level permissions). Managers only. */
export function setColumn(actor: User, id: string, col: { key?: string; label: string; kind: ColumnKind; options?: string[]; readers?: string[] }) {
  const { collection } = editable(actor, id);
  if (!canManage(actor, collection)) throw new Error("Only whoever made this table, or an admin, can change its columns");
  const full = toCollection(db.prepare("SELECT * FROM collections WHERE id = ?").get(id) as CollectionRow);
  const key = col.key || slugify(col.label, "col").replace(/-/g, "_");
  const next: Column = { key, label: col.label.trim().slice(0, 60) || key, kind: col.kind, ...(col.options?.length ? { options: col.options } : {}), ...(col.readers?.length ? { readers: col.readers } : {}) };
  const i = full.columns.findIndex((c) => c.key === key);
  if (i >= 0) full.columns[i] = next;
  else full.columns.push(next);
  db.prepare("UPDATE collections SET columns = ?, updated_at = datetime('now') WHERE id = ?").run(JSON.stringify(full.columns), id);
  return next;
}

export function setRowAccess(actor: User, id: string, access: "all" | "author") {
  const { collection } = editable(actor, id);
  if (!canManage(actor, collection)) throw new Error("Only whoever made this table, or an admin, can change who sees which rows");
  db.prepare("UPDATE collections SET row_access = ? WHERE id = ?").run(access, id);
}

export function renameCollection(actor: User, id: string, title: string) {
  const { collection } = editable(actor, id);
  if (!canManage(actor, collection)) throw new Error("Only whoever made this table, or an admin, can rename it");
  db.prepare("UPDATE collections SET title = ? WHERE id = ?").run(title.trim().slice(0, 120) || collection.title, id);
}

export function deleteCollection(actor: User, id: string) {
  const { collection } = editable(actor, id);
  if (!canManage(actor, collection)) throw new Error("Only whoever made this table, or an admin, can delete it");
  db.prepare("DELETE FROM collections WHERE id = ?").run(id);
}

export interface Comparison {
  a: Row;
  b: Row;
  fields: { key: string; label: string; before: string; after: string }[];
  text: { key: string; label: string; diff: DiffLine[]; added: number; removed: number }[];
}

/**
 * What changed between two rows, e.g. draft v2 → v5: short fields side by side, long text as a
 * line diff. `a` and `b` are row numbers (the version column) or row ids.
 */
export function compareRows(viewer: User, id: string, a: string, b: string): Comparison {
  const data = getCollection(viewer, id);
  if (!data) throw new Error("Not found");
  const find = (ref: string) => data.rows.find((r) => r.id === ref || String(r.seq) === ref);
  const ra = find(a);
  const rb = find(b);
  if (!ra || !rb) throw new Error("Pick two rows you can see");
  const cols = data.collection.columns.filter((c) => !AUTO.includes(c.kind));
  return {
    a: ra,
    b: rb,
    fields: cols
      .filter((c) => c.kind !== "longtext" && (ra.cells[c.key] ?? "") !== (rb.cells[c.key] ?? ""))
      .map((c) => ({ key: c.key, label: c.label, before: ra.cells[c.key] ?? "", after: rb.cells[c.key] ?? "" })),
    text: cols
      .filter((c) => c.kind === "longtext")
      .map((c) => {
        const diff = diffLines(ra.cells[c.key] ?? "", rb.cells[c.key] ?? "");
        return { key: c.key, label: c.label, diff, ...diffStats(diff) };
      }),
  };
}
