import type { Visibility } from "./connectors/types";

/**
 * The location tree. Every entry in the store lives at exactly one path:
 *
 *   people/<handle>/<area>/<source>   private to one person (and their agents)
 *   teams/<team>/<area>/<source>      readable by everyone on that team
 *   org/<area>/<source>               readable by everyone
 *
 * Agents browse and write by path, so knowledge one person's agent captures under
 * teams/platform/... is immediately there for a teammate's agent.
 */

export function slugify(input: string | null | undefined, fallback = "general"): string {
  const s = (input ?? "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\w\s-]/g, "")
    .trim()
    .replace(/[\s_]+/g, "-")
    .replace(/-+/g, "-");
  return s || fallback;
}

export interface RouteInput {
  visibility: Visibility;
  area: string;
  source: string;
  handle: string;
  team: string;
}

export function locationFor({ visibility, area, source, handle, team }: RouteInput): string {
  const tail = [slugify(area), slugify(source)].join("/");
  switch (visibility) {
    case "private":
      return `people/${handle}/${tail}`;
    case "team":
      return `teams/${team}/${tail}`;
    case "org":
      return `org/${tail}`;
  }
}

/** Parse a caller-supplied location and work out the visibility it implies. */
export function parseLocation(
  location: string,
  viewer: { handle: string; team: string }
): { location: string; visibility: Visibility } | { error: string } {
  const parts = location.split("/").map((p) => p.trim()).filter(Boolean);
  if (parts.some((p) => p === "." || p === ".." || !/^[\w.#@-]+$/.test(p)))
    return { error: "Location segments may only contain letters, numbers, . _ - # @" };
  const [root, owner] = parts;
  if (root === "org" && parts.length >= 2) return { location: parts.join("/"), visibility: "org" };
  if (root === "teams" && parts.length >= 3) {
    if (owner !== viewer.team) return { error: `You can only write to your own team (teams/${viewer.team}/...)` };
    return { location: parts.join("/"), visibility: "team" };
  }
  if (root === "people" && parts.length >= 3) {
    if (owner !== viewer.handle) return { error: `You can only write to your own space (people/${viewer.handle}/...)` };
    return { location: parts.join("/"), visibility: "private" };
  }
  return { error: "Location must start with people/<you>/, teams/<your-team>/ or org/ and have an area" };
}

export interface Readable {
  owner_id: string;
  team: string;
  visibility: Visibility;
}

export function canRead(entry: Readable, viewer: { id: string; team: string; teams?: string[] }): boolean {
  if (entry.visibility === "org") return true;
  if (entry.visibility === "team") return entry.team === viewer.team || Boolean(viewer.teams?.includes(entry.team));
  return entry.owner_id === viewer.id;
}

/** Only allow same-site relative paths as post-OAuth return targets. */
export function safeReturnTo(value: string | null, fallback = "/onboarding/tools"): string {
  return value && value.startsWith("/") && !value.startsWith("//") && !value.startsWith("/\\") ? value : fallback;
}
