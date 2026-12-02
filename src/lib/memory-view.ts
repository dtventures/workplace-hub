import "server-only";
import type { User } from "./repo";
import { getObject } from "./memory";
import { listCollections } from "./collections";
import { fieldsFor } from "./fields";

/** Everything about one record a person (or their agent) may see: properties, private fields they're allowed, relations grouped by type, its databases and sources. */
export function objectView(viewer: User, id: string) {
  const o = getObject(viewer, id);
  if (!o) return null;
  const { fields, hidden } = fieldsFor(viewer, id, o.object.type);
  const databases = listCollections(viewer, { parentId: id }).map((c) => ({ id: c.id, title: c.title, template: c.template, rows: c.row_count ?? 0, columns: c.columns.map((x) => x.label) }));
  return { ...o, fields, hidden_fields: hidden, databases };
}
