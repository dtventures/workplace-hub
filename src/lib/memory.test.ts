import { beforeAll, describe, expect, it } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

process.env.DATABASE_PATH = path.join(mkdtempSync(path.join(tmpdir(), "mem-")), "t.db");

const repo = await import("./repo");
const mem = await import("./memory");

const now = new Date().toISOString();
let ana: import("./repo").User, ben: import("./repo").User, cal: import("./repo").User;

beforeAll(() => {
  const mk = (email: string, name: string, team: string) => {
    const u = repo.upsertUserByEmail(email, name);
    repo.updateProfile(u.id, { name, role: "Engineer", team });
    const fresh = repo.getUser(u.id)!;
    mem.syncDirectory(fresh);
    return fresh;
  };
  ana = mk("ana@acme.com", "Ana Rivera", "Platform");
  ben = mk("ben@acme.com", "Ben Okafor", "Platform");
  cal = mk("cal@acme.com", "Cal Ito", "Sales");
});

describe("memory mapping", () => {
  it("turns an issue into a task linked to its project, assignee and customer", () => {
    const { id } = mem.saveToMemory(ana, {
      visibility: "team", location: "teams/platform/work/linear", source: "connector", connectorId: "linear", externalId: "i1",
      kind: "issue", title: "PLA-124 Northwind data migration dry run", occurredAt: now,
      refs: { project: "Ingest pipeline", status: "Todo", assignee: "me", customer: "Northwind" },
    });
    const task = mem.listObjects(ben, { type: "task" }).find((t) => t.title.includes("dry run"))!;
    expect(task.props.status).toBe("Todo");
    const full = mem.getObject(ben, task.id)!;
    const rels = full.related.map((r) => `${r.rel}:${r.object.type}:${r.object.title}`);
    expect(rels).toContain("part_of:project:Ingest pipeline");
    expect(rels).toContain("assigned_to:person:Ana Rivera");
    expect(rels).toContain("for_customer:customer:Northwind");
    expect(full.sources.map((s) => s.id)).toContain(id);
  });

  it("recognizes outside email domains as customers and known names in text", () => {
    mem.saveToMemory(ana, {
      visibility: "team", location: "teams/platform/conversations/slack", source: "connector", connectorId: "slack", externalId: "m1",
      kind: "message", title: "#team-platform", body: "Northwind wants the dry run before launch", occurredAt: now,
    });
    mem.saveToMemory(ana, {
      visibility: "private", location: "people/ana/calendar/google", source: "connector", connectorId: "google", externalId: "e1",
      kind: "event", title: "Kickoff with Globex", occurredAt: now, refs: { emails: ["hank@globex.com", "ben@acme.com"] },
    });
    const nw = mem.listObjects(ana, { type: "customer" }).find((c) => c.title === "Northwind")!;
    // The issue (for_customer) and the Slack message (by name) both point at it.
    expect(mem.getObject(ana, nw.id)!.mentions.map((m) => m.kind).sort()).toEqual(["issue", "message"]);
    expect(mem.listObjects(ana, { type: "customer" }).map((c) => c.title)).toContain("Globex");
  });

  it("never shows objects that only come from someone else's private items", () => {
    expect(mem.listObjects(ben, { type: "customer" }).map((c) => c.title)).not.toContain("Globex");
    expect(mem.listObjects(cal, { type: "task" })).toHaveLength(0);
    // People and teams from the directory are visible to everyone.
    expect(mem.listObjects(cal, { type: "person" }).map((p) => p.title)).toEqual(expect.arrayContaining(["Ana Rivera", "Ben Okafor"]));
  });

  it("finds things by meaning-ish search, objects first", async () => {
    const hits = await mem.searchMemory(ben, "northwind migration");
    expect(hits[0].title).toMatch(/Northwind/);
    expect(hits.some((h) => h.kind === "object" && h.type === "task")).toBe(true);
    expect((await mem.searchMemory(cal, "globex")).length).toBe(0);
  });

  it("re-mapping on re-sync is idempotent", () => {
    const before = mem.objectCounts(ana);
    mem.remapAll(ana);
    expect(mem.objectCounts(ana)).toEqual(before);
  });
});
