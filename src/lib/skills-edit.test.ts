import { beforeAll, describe, expect, it } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

process.env.DATABASE_PATH = path.join(mkdtempSync(path.join(tmpdir(), "skedit-")), "t.db");

const repo = await import("./repo");
const skills = await import("./skills");

type U = import("./repo").User;
let ana: U, ben: U;

beforeAll(() => {
  const mk = (email: string, name: string) => {
    const u = repo.upsertUserByEmail(email, name);
    repo.updateProfile(u.id, { name, role: "Engineer", team: "Platform" });
    return repo.getUser(u.id)!;
  };
  ana = mk("ana@acme.com", "Ana Rivera");
  ben = mk("ben@acme.com", "Ben Okafor");
});

describe("editing a skill", () => {
  const base = { name: "Slide decks", description: "Decks", visibility: "team" as const, instructions: "# Decks\n1. Read the outline", triggers: ["make a deck"], tools: [] };

  it("saves name, sharing and status in place without a new version", () => {
    const s = skills.createSkill(ana, base);
    const r = skills.updateSkill(ana, s.id, { ...base, name: "Slide decks 2027", visibility: "org", status: "paused" });
    expect(r).toEqual({ version: 1, shipped: false });
    expect(skills.getSkill(ana, s.id)).toMatchObject({ name: "Slide decks 2027", visibility: "org", status: "paused", current_version: 1 });
  });

  it("ships a new version when what runs changes, with a default note", () => {
    const s = skills.createSkill(ana, { ...base, name: "Status report" });
    const r = skills.updateSkill(ana, s.id, { ...base, name: "Status report", status: "active", triggers: ["make a deck", "weekly update"], tools: ["hub.search"] });
    expect(r).toEqual({ version: 2, shipped: true });
    const after = skills.getSkill(ana, s.id)!;
    expect(after.triggers).toEqual(["make a deck", "weekly update"]);
    expect(after.tools).toEqual(["hub.search"]);
    expect(skills.listVersions(ana, s.id)[0].changelog).toBe("Updated requests it handles, tools");
  });

  it("only lets the manager edit, and needs a name, instructions and a request", () => {
    const s = skills.createSkill(ana, { ...base, name: "Triage" });
    const edit = { ...base, name: "Triage", status: "active" as const };
    expect(() => skills.updateSkill(ben, s.id, edit)).toThrow(/manager/);
    expect(() => skills.updateSkill(ana, s.id, { ...edit, name: " " })).toThrow(/name/);
    expect(() => skills.updateSkill(ana, s.id, { ...edit, instructions: "" })).toThrow(/instructions/);
    expect(() => skills.updateSkill(ana, s.id, { ...edit, triggers: [" "] })).toThrow(/request/);
  });
});
