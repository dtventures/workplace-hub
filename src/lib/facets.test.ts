import { describe, expect, it } from "vitest";
import { applyFilters, areaOf, facetCounts } from "./facets";

const e = (location: string, visibility: "private" | "team" | "org", connector_id: string | null, title = "t") => ({
  location,
  visibility,
  connector_id,
  source: connector_id ? "connector" : "agent",
  title,
  body: null,
});

const data = [
  e("people/ana/calendar/google", "private", "google", "1:1"),
  e("teams/platform/conversations/slack", "team", "slack", "standup"),
  e("teams/platform/knowledge/runbooks", "team", null, "deploy"),
  e("org/knowledge/notion", "org", "notion", "handbook"),
];

describe("facets", () => {
  it("finds the area in each kind of location", () => {
    expect(areaOf("people/ana/calendar/google")).toBe("calendar");
    expect(areaOf("org/knowledge/notion")).toBe("knowledge");
  });

  it("filters by scope, area, source and text together", () => {
    expect(applyFilters(data, { scope: "team" }).map((x) => x.title)).toEqual(["standup", "deploy"]);
    expect(applyFilters(data, { area: "knowledge", source: "agents" }).map((x) => x.title)).toEqual(["deploy"]);
    expect(applyFilters(data, { q: "HAND" }).map((x) => x.title)).toEqual(["handbook"]);
  });

  it("counts each facet with the other filters applied", () => {
    const c = facetCounts(data, { area: "knowledge" });
    expect(c.scope).toMatchObject({ all: 2, team: 1, org: 1 });
    expect(c.area).toMatchObject({ calendar: 1, conversations: 1, knowledge: 2 });
  });
});
