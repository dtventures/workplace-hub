import { beforeAll, describe, expect, it, vi } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

process.env.DATABASE_PATH = path.join(mkdtempSync(path.join(tmpdir(), "sync-")), "t.db");
process.env.NANGO_SECRET_KEY = "test";

// A fake Dropbox behind Nango's proxy: a cursor-based change feed.
const feed: { cursor: string; entries: unknown[] }[] = [];
const calls: string[] = [];
vi.mock("./nango", () => ({
  nangoConfigured: () => true,
  nangoFetch: () => ({
    get: async () => ({}),
    post: async (_conn: string, endpoint: string, body: { cursor?: string }) => {
      calls.push(`${endpoint}:${body.cursor ?? ""}`);
      const page = endpoint.endsWith("/continue") ? feed.find((f) => f.cursor === body.cursor) : feed[0];
      const i = feed.indexOf(page!);
      const next = feed[i + 1];
      return { entries: page?.entries ?? [], cursor: next?.cursor ?? body.cursor ?? "c0", has_more: false };
    },
  }),
}));

const repo = await import("./repo");
const { saveNangoConnection } = await import("./oauth");
const { runSync } = await import("./sync");
const { getConnector } = await import("./connectors/registry");
const mem = await import("./memory");

let ana: import("./repo").User;
const file = (name: string) => ({ ".tag": "file", name, path_display: `/${name}`, path_lower: `/${name.toLowerCase()}`, server_modified: new Date().toISOString() });

beforeAll(() => {
  const u = repo.upsertUserByEmail("ana@acme.com", "Ana Rivera");
  repo.updateProfile(u.id, { name: "Ana Rivera", role: "Engineer", team: "Platform" });
  ana = repo.getUser(u.id)!;
  saveNangoConnection(ana, getConnector("dropbox")!, "conn-1", "ana@acme.com");
});

describe("continuous sync", () => {
  it("first run reads everything, later runs only ask for changes since the cursor, and deletes apply", async () => {
    feed.push({ cursor: "c0", entries: [file("Northwind MSA.pdf"), file("Q1 2027 plan.docx")] });
    feed.push({ cursor: "c1", entries: [] });
    const first = await runSync(ana, "dropbox", { trigger: "connect" });
    expect(first.count).toBe(2);
    expect(calls.at(-1)).toBe("/2/files/list_folder:");

    feed[1].entries = [file("Pricing.xlsx"), { ".tag": "deleted", name: "Northwind MSA.pdf", path_lower: "/northwind msa.pdf" }];
    const second = await runSync(ana, "dropbox", { trigger: "push" });
    expect(calls.at(-1)).toBe("/2/files/list_folder/continue:c1");
    expect(second).toEqual({ count: 1, deleted: 1 });
    const titles = repo.queryEntries(ana, {}).map((e) => e.title).sort();
    expect(titles).toEqual(["Pricing.xlsx", "Q1 2027 plan.docx"]);
    // Every change is mapped on ingest: the plan file lands in the Q1 2027 plan.
    expect(mem.navigate(ana, "Q1 2027")!.related.document.map((d) => d.title)).toContain("Q1 2027 plan.docx");
    expect(repo.getConnection(ana.id, "dropbox")!.provider).toBe("nango");
  });
});
