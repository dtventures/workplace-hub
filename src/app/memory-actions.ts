"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/session";
import { createObject, createTeamspace, linkObjects, setSpaceMember, unlinkObjects, updateObject } from "@/lib/memory";
import { addRow, createCollection, deleteCollection, deleteRow, renameCollection, setColumn, setRowAccess, updateRow } from "@/lib/collections";
import { defineField, setFieldValue } from "@/lib/fields";
import { audit } from "@/lib/audit";
import type { ColumnKind, ObjectType, Relation } from "@/lib/ontology";

export type Result = { ok?: string; error?: string; id?: string };

async function run(fn: () => Result | void, done?: string): Promise<Result> {
  try {
    const r = fn();
    revalidatePath("/hub", "layout");
    return r ?? { ok: done };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Something went wrong" };
  }
}

export async function createRecord(input: { type: ObjectType; title: string; space: string; props?: Record<string, string>; links?: { rel: Relation; to: string }[] }) {
  const user = await requireUser();
  return run(() => {
    const o = createObject(user, input);
    audit(user, "web", "memory.created", o.id, { type: o.type, space: input.space });
    return { ok: `Created ${o.title}`, id: o.id };
  });
}

export async function updateRecord(id: string, patch: { title?: string; props?: Record<string, string>; space?: string }) {
  const user = await requireUser();
  return run(() => updateObject(user, id, patch), "Saved");
}

export async function linkRecords(from: string, rel: Relation, to: string) {
  const user = await requireUser();
  return run(() => {
    linkObjects(user, from, rel, to);
    audit(user, "web", "memory.linked", from, { rel, to });
  }, "Linked");
}

export async function unlinkRecords(from: string, rel: Relation, to: string) {
  const user = await requireUser();
  return run(() => {
    unlinkObjects(user, from, rel, to);
    audit(user, "web", "memory.unlinked", from, { rel, to });
  }, "Removed");
}

export async function newDatabase(input: { parentId?: string; space?: string; template: string; title?: string; rowAccess?: "all" | "author" }) {
  const user = await requireUser();
  return run(() => ({ ok: "Database added", id: createCollection(user, input).id }));
}

export async function addDatabaseRow(id: string, cells: Record<string, string>) {
  const user = await requireUser();
  return run(() => ({ ok: "Row added", id: addRow(user, id, cells).id }));
}

export async function saveDatabaseRow(id: string, rowId: string, cells: Record<string, string>) {
  const user = await requireUser();
  return run(() => updateRow(user, id, rowId, cells), "Saved");
}

export async function removeDatabaseRow(id: string, rowId: string) {
  const user = await requireUser();
  return run(() => deleteRow(user, id, rowId), "Row deleted");
}

export async function saveColumn(id: string, col: { key?: string; label: string; kind: ColumnKind; options?: string[]; readers?: string[] }) {
  const user = await requireUser();
  return run(() => {
    setColumn(user, id, col);
    audit(user, "web", "memory.column", id, { key: col.key, readers: col.readers });
  }, "Column saved");
}

export async function saveRowAccess(id: string, access: "all" | "author") {
  const user = await requireUser();
  return run(() => setRowAccess(user, id, access), access === "author" ? "Everyone now sees only the rows they wrote" : "Everyone sees every row");
}

export async function renameDatabase(id: string, title: string) {
  const user = await requireUser();
  return run(() => renameCollection(user, id, title), "Renamed");
}

export async function removeDatabase(id: string) {
  const user = await requireUser();
  return run(() => deleteCollection(user, id), "Database deleted");
}

export async function addTeamspace(name: string, description?: string) {
  const user = await requireUser();
  return run(() => {
    const slug = createTeamspace(user, name, description);
    audit(user, "web", "teamspace.created", slug);
    return { ok: `${name} created`, id: `team:${slug}` };
  });
}

export async function setTeamspaceMember(space: string, userId: string, member: boolean) {
  const user = await requireUser();
  return run(() => {
    setSpaceMember(user, space, userId, member);
    audit(user, "web", member ? "teamspace.member_added" : "teamspace.member_removed", space, { userId });
  }, member ? "Added. They can see everything shared with this teamspace." : "Removed");
}

export async function addPrivateField(type: ObjectType, label: string, readers: string[], kind: "text" | "number" | "date" | "url" = "text") {
  const user = await requireUser();
  return run(() => {
    const f = defineField(user, { type, label, readers, kind });
    audit(user, "web", "memory.field_defined", `${type}.${f.key}`, { readers });
  }, `${label} added`);
}

export async function saveFieldValue(objectId: string, key: string, value: string) {
  const user = await requireUser();
  return run(() => setFieldValue(user, objectId, key, value), "Saved");
}
