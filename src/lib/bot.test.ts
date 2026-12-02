import { beforeAll, describe, expect, it } from "vitest";
import { createHmac } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

process.env.DATABASE_PATH = path.join(mkdtempSync(path.join(tmpdir(), "bot-")), "t.db");
delete process.env.ANTHROPIC_API_KEY;

const repo = await import("./repo");
const mem = await import("./memory");
const bot = await import("./bot");

let ana: import("./repo").User, cal: import("./repo").User;
const now = new Date().toISOString();

beforeAll(() => {
  const mk = (email: string, name: string, team: string) => {
    const u = repo.upsertUserByEmail(email, name);
    repo.updateProfile(u.id, { name, role: "Engineer", team });
    return repo.getUser(u.id)!;
  };
  ana = mk("ana@acme.com", "Ana Rivera", "Platform");
  cal = mk("cal@acme.com", "Cal Ito", "Sales");
  mem.saveToMemory(ana, {
    visibility: "team", location: "teams/platform/knowledge/notion", source: "connector", connectorId: "notion", externalId: "rb",
    kind: "document", title: "Deploy runbook", body: "Run make ship from the repo root.", occurredAt: now,
  });
});

describe("slack signature", () => {
  const secret = "s3cret";
  const sign = (body: string, ts: number) => "v0=" + createHmac("sha256", secret).update(`v0:${ts}:${body}`).digest("hex");
  it("accepts a fresh, correctly signed request", () => {
    const ts = Math.floor(Date.now() / 1000);
    expect(bot.verifySlackSignature("a=1", String(ts), sign("a=1", ts), secret)).toBe(true);
  });
  it("rejects tampering and replays", () => {
    const ts = Math.floor(Date.now() / 1000);
    expect(bot.verifySlackSignature("a=2", String(ts), sign("a=1", ts), secret)).toBe(false);
    const old = ts - 600;
    expect(bot.verifySlackSignature("a=1", String(old), sign("a=1", old), secret)).toBe(false);
  });
});

describe("bot answers", () => {
  it("answers from Memory as the asker, and only with what they can see", async () => {
    const a = await bot.handleBotMessage(ana, "<@U123> how do we deploy? runbook");
    expect(a.text).toContain("Deploy runbook");
    const c = await bot.handleBotMessage(cal, "deploy runbook");
    expect(c.text).not.toContain("Deploy runbook|");
    expect(c.hits.some((h) => h.title === "Deploy runbook")).toBe(false);
  });
  it("saves notes to the team's knowledge", async () => {
    const r = await bot.handleBotMessage(ana, "save Standups are at 10:15 this week");
    expect(r.text).toContain("teams/platform/knowledge/slack");
    const hits = await mem.searchMemory(ana, "standups 10:15");
    expect(hits[0]?.title).toContain("Standups are at 10:15");
  });
});
