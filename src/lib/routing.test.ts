import { describe, expect, it } from "vitest";
import { canRead, locationFor, parseLocation, safeReturnTo, slugify } from "./routing";

describe("routing", () => {
  it("routes by visibility", () => {
    const base = { area: "calendar", source: "google", handle: "ana", team: "platform" };
    expect(locationFor({ ...base, visibility: "private" })).toBe("people/ana/calendar/google");
    expect(locationFor({ ...base, visibility: "team" })).toBe("teams/platform/calendar/google");
    expect(locationFor({ ...base, visibility: "org" })).toBe("org/calendar/google");
  });

  it("slugifies teams", () => {
    expect(slugify("Growth & Data")).toBe("growth-data");
    expect(slugify("")).toBe("general");
  });

  it("only lets callers write to their own space and team", () => {
    const me = { handle: "ana", team: "platform" };
    expect(parseLocation("people/ana/notes", me)).toEqual({ location: "people/ana/notes", visibility: "private" });
    expect(parseLocation("teams/platform/knowledge/runbooks", me)).toMatchObject({ visibility: "team" });
    expect(parseLocation("org/handbook", me)).toMatchObject({ visibility: "org" });
    expect(parseLocation("people/bob/notes", me)).toHaveProperty("error");
    expect(parseLocation("teams/sales/knowledge", me)).toHaveProperty("error");
    expect(parseLocation("teams/platform/../sales", me)).toHaveProperty("error");
    expect(parseLocation("random/place", me)).toHaveProperty("error");
  });

  it("enforces read visibility", () => {
    const viewer = { id: "u1", team: "platform" };
    expect(canRead({ owner_id: "u2", team: "sales", visibility: "org" }, viewer)).toBe(true);
    expect(canRead({ owner_id: "u2", team: "platform", visibility: "team" }, viewer)).toBe(true);
    expect(canRead({ owner_id: "u2", team: "sales", visibility: "team" }, viewer)).toBe(false);
    expect(canRead({ owner_id: "u2", team: "platform", visibility: "private" }, viewer)).toBe(false);
    expect(canRead({ owner_id: "u1", team: "platform", visibility: "private" }, viewer)).toBe(true);
  });

  it("rejects open redirects", () => {
    expect(safeReturnTo("/hub?tab=tools")).toBe("/hub?tab=tools");
    expect(safeReturnTo("//evil.com")).toBe("/onboarding/tools");
    expect(safeReturnTo("https://evil.com")).toBe("/onboarding/tools");
    expect(safeReturnTo("/\\evil.com")).toBe("/onboarding/tools");
  });
});
