import { beforeAll, describe, expect, it } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

process.env.DATABASE_PATH = path.join(mkdtempSync(path.join(tmpdir(), "cos-")), "t.db");

const repo = await import("./repo");
const mem = await import("./memory");
const col = await import("./collections");
const fields = await import("./fields");
const { parseQuarter, quartersIn } = await import("./ontology");
const { diffLines } = await import("./diff");

type U = import("./repo").User;
let admin: U, ana: U, ben: U, cal: U;
const now = new Date().toISOString();

beforeAll(() => {
  const mk = (email: string, name: string, team: string) => {
    const u = repo.upsertUserByEmail(email, name);
    repo.updateProfile(u.id, { name, role: "Engineer", team });
    const fresh = repo.getUser(u.id)!;
    mem.syncDirectory(fresh);
    return fresh;
  };
  admin = mk("ops@acme.com", "Olu Ops", "People");
  ana = mk("ana@acme.com", "Ana Rivera", "Platform");
  ben = mk("ben@acme.com", "Ben Okafor", "Platform");
  cal = mk("cal@acme.com", "Cal Ito", "Sales");
});

const save = (u: U, over: Partial<Parameters<typeof mem.saveToMemory>[1]>) =>
  mem.saveToMemory(u, { visibility: "team", location: "teams/x", source: "connector", connectorId: "test", externalId: String(Math.random()), kind: "message", title: "t", occurredAt: now, ...over });

describe("quarters", () => {
  it("parses the ways people write a quarter", () => {
    expect(parseQuarter("Q4 2026")).toMatchObject({ key: "q4-2026", title: "Q4 2026", start: "2026-10-01", end: "2026-12-31" });
    expect(parseQuarter("2027 Q1")?.key).toBe("q1-2027");
    expect(parseQuarter("q2-2027")?.key).toBe("q2-2027");
    expect(quartersIn("ship by Q4 2026, review in Q1 2027 and Q4 2026").map((q) => q.key)).toEqual(["q4-2026", "q1-2027"]);
  });
});

describe("groups: access follows membership", () => {
  it("adding someone to a teamspace shares that team's items with them", () => {
    save(ana, { title: "Platform roadmap", kind: "document", visibility: "team", refs: { project: "Atlas" } });
    expect(mem.listObjects(cal, { type: "document" }).map((o) => o.title)).not.toContain("Platform roadmap");
    mem.setSpaceMember(admin, "team:platform", cal.id, true);
    expect(mem.listObjects(cal, { type: "document" }).map((o) => o.title)).toContain("Platform roadmap");
    expect(repo.queryEntries(cal, { q: "Platform roadmap" })).toHaveLength(1);
    // ...and so does their person record: a member of both teams.
    const calP = mem.listObjects(admin, { type: "person" }).find((p) => p.title === "Cal Ito")!;
    expect(mem.getObject(admin, calP.id)!.related.filter((r) => r.rel === "member_of").map((r) => r.object.title).sort()).toEqual(["Platform", "Sales"]);
    mem.setSpaceMember(admin, "team:platform", cal.id, false);
    expect(mem.listObjects(cal, { type: "document" }).map((o) => o.title)).not.toContain("Platform roadmap");
  });

  it("only admins change membership", () => {
    expect(() => mem.setSpaceMember(ana, "team:sales", ben.id, true)).toThrow(/admin/);
  });

  it("records filed in a space are visible to exactly that space", () => {
    const p = mem.createObject(ana, { type: "project", title: "Secret launch", space: "team:platform" });
    expect(mem.getObject(ben, p.id)).not.toBeNull();
    expect(mem.getObject(cal, p.id)).toBeNull();
    const mine = mem.createObject(ana, { type: "document", title: "My scratch", space: `user:${ana.id}` });
    expect(mem.getObject(ben, mine.id)).toBeNull();
    expect(() => mem.createObject(ana, { type: "project", title: "x", space: "team:sales" })).toThrow();
  });
});

describe("meetings", () => {
  it("merge the calendar event and the transcript into one meeting with attendees and project", () => {
    const day = "2026-11-20T15:00:00.000Z";
    save(ana, { kind: "event", title: "Northwind kickoff", occurredAt: day, refs: { emails: ["ben@acme.com", "dana@northwind.com"] } });
    save(ana, { kind: "meeting", title: "Transcript: Northwind kickoff", body: "Dana: launch in Q1 2027", occurredAt: day, refs: { project: "Ingest pipeline" } });
    const ms = mem.listObjects(ana, { type: "meeting" }).filter((m) => m.title === "Northwind kickoff");
    expect(ms).toHaveLength(1);
    const full = mem.getObject(ana, ms[0].id)!;
    const rels = full.related.map((r) => `${r.rel}:${r.object.title}`);
    expect(rels).toContain("attended_by:Ben Okafor");
    expect(rels).toContain("part_of:Ingest pipeline");
    expect(rels).toContain("in_plan:Q1 2027");
    expect(full.sources).toHaveLength(2);
  });

  it("a restricted meeting is visible only to the people in it", () => {
    const m = mem.createObject(ana, { type: "meeting", title: "Comp review", space: "attendees" });
    const benP = mem.listObjects(ana, { type: "person" }).find((p) => p.title === "Ben Okafor")!;
    mem.linkObjects(ana, m.id, "attended_by", benP.id);
    expect(mem.getObject(ana, m.id)).not.toBeNull();
    expect(mem.getObject(ben, m.id)).not.toBeNull();
    expect(mem.getObject(cal, m.id)).toBeNull();
    expect(mem.listObjects(cal, { type: "meeting" }).map((x) => x.title)).not.toContain("Comp review");
  });
});

describe("relations and navigation", () => {
  it("manager links build an org chart and refuse cycles", () => {
    const person = (n: string) => mem.listObjects(admin, { type: "person" }).find((p) => p.title === n)!.id;
    mem.linkObjects(admin, person("Ana Rivera"), "reports_to", person("Olu Ops"));
    mem.linkObjects(admin, person("Ben Okafor"), "reports_to", person("Ana Rivera"));
    expect(() => mem.linkObjects(admin, person("Olu Ops"), "reports_to", person("Ben Okafor"))).toThrow(/already reports/);
    expect(() => mem.linkObjects(ben, person("Ana Rivera"), "reports_to", person("Cal Ito"))).toThrow(/admin/);
    const root = mem.orgChart(ana).find((n) => n.title === "Olu Ops")!;
    expect(root.reports[0].title).toBe("Ana Rivera");
    expect(root.reports[0].reports[0].title).toBe("Ben Okafor");
  });

  it("one call from a quarter returns its meetings, docs and tasks, including through its projects", () => {
    const q = mem.createObject(ana, { type: "plan", title: "Q1 2027", space: "org" });
    expect(q.title).toBe("Q1 2027");
    const proj = mem.createObject(ana, { type: "project", title: "Atlas GA", space: "org" });
    mem.linkObjects(ana, proj.id, "in_plan", q.id);
    const anaP = mem.listObjects(ana, { type: "person" }).find((p) => p.title === "Ana Rivera")!;
    mem.linkObjects(ana, proj.id, "dri", anaP.id);
    save(ana, { kind: "issue", title: "Atlas GA checklist", visibility: "org", refs: { project: "Atlas GA", status: "Todo" } });
    const direct = mem.navigate(ana, "Q1 2027", { types: ["meeting", "project", "task"] })!;
    expect(direct.object.title).toBe("Q1 2027");
    expect(direct.related.meeting.map((m) => m.title)).toContain("Northwind kickoff");
    expect(direct.related.project.map((p) => p.title)).toContain("Atlas GA");
    const deep = mem.navigate(ana, "q1-2027", { types: ["task"], depth: 2 })!;
    expect(deep.related.task.map((t) => t.title)).toContain("Atlas GA checklist");
    expect(mem.navigate(ana, "Atlas GA")!.related.person.map((p) => p.title)).toContain("Ana Rivera");
  });

  it("won't link types the ontology doesn't allow", () => {
    const t = mem.createObject(ana, { type: "task", title: "x", space: "org" });
    const c = mem.createObject(ana, { type: "customer", title: "Initech", space: "org" });
    expect(() => mem.linkObjects(ana, t.id, "dri", c.id)).toThrow();
  });
});

describe("databases inside records", () => {
  it("a draft tracker numbers and timestamps versions, and compares two", () => {
    const p = mem.createObject(ana, { type: "project", title: "Guidebook", space: "org" });
    const d = col.createCollection(ana, { parentId: p.id, template: "drafts" });
    const v1 = col.addRow(ana, d.id, { name: "First draft", content: "Intro\nPermissions\nMeetings" });
    const v2 = col.addRow(ben, d.id, { name: "Second draft", status: "In review", content: "Intro\nGroups and permissions\nMeetings\nSync" });
    expect([v1.cells.version, v2.cells.version]).toEqual(["1", "2"]);
    expect(v2.cells.author).toBe("Ben Okafor");
    expect(v1.cells.created).toMatch(/^\d{4}-/);
    const cmp = col.compareRows(cal, d.id, "1", "2");
    expect(cmp.fields.map((f) => f.key).sort()).toEqual(["name", "status"]);
    expect(cmp.text[0]).toMatchObject({ added: 2, removed: 1 });
  });

  it("row-level: people see only the reviews they wrote; column-level: salary only for its group", () => {
    const d = col.createCollection(admin, { space: "org", template: "blank", title: "Performance reviews", rowAccess: "author" });
    col.addRow(ana, d.id, { name: "Review of Ben", notes: "Great quarter" });
    col.addRow(cal, d.id, { name: "Review of Ana", notes: "Solid" });
    expect(col.getCollection(ana, d.id)!.rows.map((r) => r.cells.name)).toEqual(["Review of Ben"]);
    expect(col.getCollection(ana, d.id)!.hidden_rows).toBe(1);
    expect(col.getCollection(admin, d.id)!.rows).toHaveLength(2);

    col.setColumn(admin, d.id, { key: "notes", label: "Notes", kind: "longtext", readers: ["people"] });
    expect(col.getCollection(ana, d.id)!.rows[0].cells.notes).toBeUndefined();
    expect(col.getCollection(ana, d.id)!.hidden_columns).toBe(1);
    expect(() => col.compareRows(ana, d.id, "1", "2")).toThrow();
    expect(() => col.setColumn(ana, d.id, { key: "notes", label: "Notes", kind: "longtext" })).toThrow();
  });

  it("private properties on a core database: Salary on People for People Ops only", () => {
    fields.defineField(admin, { type: "person", label: "Salary", kind: "number", readers: ["people"] });
    expect(() => fields.defineField(ana, { type: "person", label: "Bonus" })).toThrow(/admin/);
    const benP = mem.listObjects(admin, { type: "person" }).find((p) => p.title === "Ben Okafor")!;
    fields.setFieldValue(admin, benP.id, "salary", "150000");
    expect(fields.fieldsFor(admin, benP.id, "person").fields[0].value).toBe("150000");
    expect(fields.fieldsFor(ben, benP.id, "person")).toEqual({ fields: [], hidden: 1 });
    expect(() => fields.setFieldValue(ben, benP.id, "salary", "999999")).toThrow();
  });
});

describe("diff", () => {
  it("finds added and removed lines", () => {
    expect(diffLines("a\nb\nc", "a\nc\nd").map((l) => l.op + l.text)).toEqual(["samea", "delb", "samec", "addd"]);
  });
});
