/** Helpers for filtering context by scope, area and source instead of raw location paths. */
export type Scope = "all" | "private" | "team" | "org";

export const SCOPES: { id: Scope; label: string }[] = [
  { id: "all", label: "All" },
  { id: "private", label: "Just me" },
  { id: "team", label: "My team" },
  { id: "org", label: "Everyone" },
];

/** people/<h>/<area>/…, teams/<t>/<area>/…, org/<area>/… */
export function areaOf(location: string): string {
  const parts = location.split("/");
  return (parts[0] === "org" ? parts[1] : parts[2]) ?? "other";
}

export const AREA_LABELS: Record<string, string> = {
  calendar: "Calendar",
  work: "My work",
  docs: "Docs",
  knowledge: "Knowledge",
  conversations: "Conversations",
  code: "Code",
  skills: "Skills",
};

export const areaLabel = (a: string) => AREA_LABELS[a] ?? a.charAt(0).toUpperCase() + a.slice(1).replace(/-/g, " ");

export interface Facetable {
  location: string;
  visibility: "private" | "team" | "org";
  connector_id: string | null;
  source: string;
  title: string;
  body: string | null;
}

export interface Filters {
  scope?: Scope;
  area?: string;
  source?: string;
  q?: string;
}

/** Source key: the connector, or "agents" for anything an agent or person wrote directly. */
export const sourceOf = (e: Facetable) => (e.source === "connector" && e.connector_id ? e.connector_id : "agents");

export function applyFilters<T extends Facetable>(entries: T[], f: Filters, skip?: keyof Filters): T[] {
  const q = f.q?.toLowerCase().trim();
  return entries.filter(
    (e) =>
      (skip === "scope" || !f.scope || f.scope === "all" || e.visibility === f.scope) &&
      (skip === "area" || !f.area || areaOf(e.location) === f.area) &&
      (skip === "source" || !f.source || sourceOf(e) === f.source) &&
      (!q || e.title.toLowerCase().includes(q) || (e.body ?? "").toLowerCase().includes(q))
  );
}

/** Counts per value, each computed with the other filters applied (so chips never lead to zero results). */
export function facetCounts<T extends Facetable>(entries: T[], f: Filters) {
  const count = (list: T[], key: (e: T) => string) =>
    list.reduce<Record<string, number>>((m, e) => ((m[key(e)] = (m[key(e)] ?? 0) + 1), m), {});
  const byScope = count(applyFilters(entries, f, "scope"), (e) => e.visibility);
  return {
    scope: { ...byScope, all: applyFilters(entries, f, "scope").length },
    area: count(applyFilters(entries, f, "area"), (e) => areaOf(e.location)),
    source: count(applyFilters(entries, f, "source"), sourceOf),
  };
}
