import { beforeAll, describe, expect, it } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

process.env.DATABASE_PATH = path.join(mkdtempSync(path.join(tmpdir(), "fresh-")), "t.db");
delete process.env.ANTHROPIC_API_KEY;

const repo = await import("./repo");
const mem = await import("./memory");
const fresh = await import("./freshness");
const audit = await import("./audit");

let ana: import("./repo").User, ben: import("./repo").User, cal: import("./repo").User;
const ago = (h: number) => new Date(Date.now() - h * 3600_000).toISOString();
const RUNBOOK = "1. Make sure CI is green.\n2. Run `make deploy` from the repo root.\n3. Roll back with `make rollback`.";

beforeAll(() => {
  const mk = (email: string, name: string, team: string) => {
    const u = repo.upsertUserByEmail(email, name);
    repo.updateProfile(u.id, { name, role: "Engineer", team });
    return repo.getUser(u.id)!;
  };
  ana = mk("ana@acme.com", "Ana Rivera", "Platform");
  ben = mk("ben@acme.com", "Ben Okafor", "Platform");
  cal = mk("cal@acme.com", "Cal Ito", "Sales");
});

describe("extractChanges", () => {
  it.each([
    ["Deploys now go through `make ship` instead of `make deploy`.", "make deploy", "make ship"],
    ["We moved the docs from Confluence to Notion last week", "Confluence", "Notion"],
    ["The #ops channel has been replaced by #platform-oncall", "#ops channel", "#platform-oncall"],
    ["legacy-api is deprecated, use api-v2", "legacy-api", "api-v2"],
    ["Use Postgres 16 instead of Postgres 14 for new services", "Postgres 14", "Postgres 16"],
  ])("%s", (text, from, to) => {
    expect(fresh.extractChanges(text)).toContainEqual({ from, to });
  });

  it("ignores text without a stated change", () => {
    expect(fresh.extractChanges("Standup moved to 10:15 tomorrow because of the all-hands.")).toEqual([]);
  });
});

describe("doc freshness", () => {
  it("drafts a fix for the doc's owner and applies it on approval, keeping versions", () => {
    const doc = mem.saveToMemory(ana, {
      visibility: "team", location: "teams/platform/knowledge/notion", source: "connector", connectorId: "notion", externalId: "runbook",
      kind: "document", title: "Deploy runbook", body: RUNBOOK, occurredAt: ago(400),
    });
    mem.saveToMemory(ben, {
      visibility: "team", location: "teams/platform/chat/slack", source: "connector", connectorId: "slack", externalId: "m1",
      kind: "message", title: "#team-platform", body: "Heads up: deploys now go through `make ship` instead of `make deploy`.", author: "Ben", occurredAt: ago(2),
    });
    const [u] = fresh.listDocUpdates(ana, { mine: true });
    expect(u.old_text).toBe("2. Run `make deploy` from the repo root.");
    expect(u.new_text).toBe("2. Run `make ship` from the repo root.");
    expect(() => fresh.decideDocUpdate(ben, u.id, "approve")).toThrow(/owner/);

    expect(fresh.decideDocUpdate(ana, u.id, "approve")).toBe("approved");
    const after = mem.getEntryFor(ben, doc.id)!;
    expect(after.body).toContain("`make ship`");
    expect(after.body).toContain("`make rollback`");
    const versions = mem.listEntryVersions(ana, doc.id);
    expect(versions.map((v) => v.change_kind)).toEqual(["approved_update", "sync"]);

    // A re-sync with the same source text keeps the approved fix.
    mem.saveToMemory(ana, {
      visibility: "team", location: "teams/platform/knowledge/notion", source: "connector", connectorId: "notion", externalId: "runbook",
      kind: "document", title: "Deploy runbook", body: RUNBOOK, occurredAt: ago(400),
    });
    expect(mem.getEntryFor(ana, doc.id)!.body).toContain("`make ship`");
    expect(audit.listAudit(ana).some((a) => a.action === "doc.update_approved")).toBe(true);
  });

  it("never drafts from evidence the doc's owner can't see", () => {
    mem.saveToMemory(cal, {
      visibility: "private", location: "people/cal/notes", source: "agent", connectorId: "agent", externalId: "n1",
      kind: "memory", title: "Sales playbook", body: "Book demos in Calendly.", occurredAt: ago(300),
    });
    mem.saveToMemory(ana, {
      visibility: "private", location: "people/ana/chat", source: "connector", connectorId: "slack", externalId: "dm1",
      kind: "message", title: "DM", body: "We switched from Calendly to Chili Piper", occurredAt: ago(1),
    });
    expect(fresh.listDocUpdates(cal, { mine: true })).toEqual([]);
  });
});

describe("roles", () => {
  it("makes the first person admin and keeps at least one", () => {
    expect(ana.access).toBe("admin");
    expect(ben.access).toBe("member");
    expect(() => audit.listAudit(ben)).toThrow();
    expect(() => audit.setAccess(ana, ana.id, "member")).toThrow(/at least one admin/);
    audit.setAccess(ana, ben.id, "admin");
    expect(repo.getUser(ben.id)!.access).toBe("admin");
  });
});
