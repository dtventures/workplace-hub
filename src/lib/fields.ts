import "server-only";
import { db } from "./db";
import { isAdmin, teamsOf, type User } from "./repo";
import { getObject } from "./memory";
import { slugify } from "./routing";
import type { ObjectType } from "./ontology";

/**
 * Extra properties on a core database, each with its own readers (column-level permissions):
 * Salary on People for People Ops only, without a second, redundant People database.
 * Values are stored apart from the record, so a restricted value is never read out for
 * someone outside its groups, by the UI or by an agent.
 */
export interface FieldDef {
  type: ObjectType;
  key: string;
  label: string;
  kind: "text" | "number" | "date" | "url";
  readers: string[];
}

const toDef = (r: Omit<FieldDef, "readers"> & { readers: string }): FieldDef => ({ ...r, readers: JSON.parse(r.readers) });

export function canRead(viewer: User, f: Pick<FieldDef, "readers">) {
  if (!f.readers.length || isAdmin(viewer)) return true;
  const mine = new Set(teamsOf(viewer));
  return f.readers.some((g) => mine.has(g));
}

export function listFields(type: ObjectType): FieldDef[] {
  return (db.prepare("SELECT type, key, label, kind, readers FROM object_fields WHERE type = ? ORDER BY created_at").all(type) as never[]).map(toDef);
}

/** The fields this viewer can read on a record, with values. Restricted ones they can't read are only counted. */
export function fieldsFor(viewer: User, objectId: string, type: ObjectType) {
  const defs = listFields(type);
  const vals = new Map((db.prepare("SELECT key, value FROM object_field_values WHERE object_id = ?").all(objectId) as { key: string; value: string }[]).map((r) => [r.key, r.value]));
  const visible = defs.filter((d) => canRead(viewer, d));
  return { fields: visible.map((d) => ({ ...d, value: vals.get(d.key) ?? "" })), hidden: defs.length - visible.length };
}

export function defineField(actor: User, input: { type: ObjectType; label: string; kind?: FieldDef["kind"]; readers?: string[] }): FieldDef {
  if (!isAdmin(actor)) throw new Error("Only an admin can add a property to a core database");
  const key = slugify(input.label, "field").replace(/-/g, "_");
  db.prepare(
    "INSERT INTO object_fields (type, key, label, kind, readers, created_by) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (type, key) DO UPDATE SET label = excluded.label, kind = excluded.kind, readers = excluded.readers"
  ).run(input.type, key, input.label.trim().slice(0, 60), input.kind ?? "text", JSON.stringify(input.readers ?? []), actor.id);
  return listFields(input.type).find((f) => f.key === key)!;
}

export function setFieldValue(actor: User, objectId: string, key: string, value: string) {
  const o = getObject(actor, objectId)?.object;
  if (!o) throw new Error("Not found");
  const def = listFields(o.type).find((f) => f.key === key);
  if (!def) throw new Error("No such property");
  if (!canRead(actor, def)) throw new Error("You can't edit a property you can't see");
  if (!value.trim()) db.prepare("DELETE FROM object_field_values WHERE object_id = ? AND key = ?").run(objectId, key);
  else
    db.prepare(
      "INSERT INTO object_field_values (object_id, key, value, updated_by) VALUES (?, ?, ?, ?) ON CONFLICT (object_id, key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = datetime('now')"
    ).run(objectId, key, value.trim().slice(0, 2000), actor.id);
}
