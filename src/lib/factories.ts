import "server-only";
import { randomUUID } from "node:crypto";
import { db } from "./db";
import { slugify } from "./routing";
import { recordEvent, teamOf, type User } from "./repo";

/**
 * Factories are shared agents that run as central infrastructure.
 *
 * Personal agents don't run their own copy of a procedure (where it can break invisibly on
 * someone's laptop). They send a request here. The factory's manager, a person or an agent,
 * sees every run, its inputs, outputs, failures and feedback, and ships a new version of the
 * instructions centrally. That loop is what lets the work improve itself over time.
 *
 * The agent-facing flow:
 *   1. User asks their agent for a task. Agent calls matchFactories(task).
 *   2. Confident match: agent routes the task to that factory with requestRun().
 *   3. No match: agent does the task itself and asks "make this a factory?"; on yes it calls
 *      createFactory() with the procedure it followed, so the next request is routed.
 *
 * Execution is pluggable: runs are queued here and claimed by a worker (claimRun/completeRun).
 */

export type FactoryStatus = "draft" | "active" | "paused";

export interface Factory {
  id: string;
  slug: string;
  name: string;
  description: string;
  team: string;
  visibility: "team" | "org";
  manager_id: string;
  manager_name?: string;
  triggers: string[];
  current_version: number;
  status: FactoryStatus;
  created_at: string;
  updated_at: string;
  instructions?: string;
  stats?: { runs: number; succeeded: number; failed: number; queued: number; up: number; down: number };
}

export interface FactoryRun {
  id: string;
  factory_id: string;
  version: number;
  requester_id: string;
  requester_name?: string;
  via: string | null;
  input: string;
  status: "queued" | "running" | "succeeded" | "failed";
  output: string | null;
  error: string | null;
  rating: -1 | 1 | null;
  feedback: string | null;
  created_at: string;
  completed_at: string | null;
}

type FactoryRow = Omit<Factory, "triggers"> & { triggers: string };
const toFactory = (r: FactoryRow): Factory => ({ ...r, triggers: JSON.parse(r.triggers) });

const VISIBLE = "(f.visibility = 'org' OR f.team = ?)";

import { scoreFactory } from "./matching";
import { AUTO_ROUTE_THRESHOLD } from "./matching-threshold";

export { AUTO_ROUTE_THRESHOLD };

/* ───────────── queries ───────────── */

export function listFactories(viewer: User): Factory[] {
  const rows = db
    .prepare(
      `SELECT f.*, u.name AS manager_name,
         (SELECT COUNT(*) FROM factory_runs r WHERE r.factory_id = f.id) AS runs,
         (SELECT COUNT(*) FROM factory_runs r WHERE r.factory_id = f.id AND r.status = 'succeeded') AS succeeded,
         (SELECT COUNT(*) FROM factory_runs r WHERE r.factory_id = f.id AND r.status = 'failed') AS failed,
         (SELECT COUNT(*) FROM factory_runs r WHERE r.factory_id = f.id AND r.status IN ('queued','running')) AS queued,
         (SELECT COUNT(*) FROM factory_runs r WHERE r.factory_id = f.id AND r.rating = 1) AS up,
         (SELECT COUNT(*) FROM factory_runs r WHERE r.factory_id = f.id AND r.rating = -1) AS down
       FROM factories f JOIN users u ON u.id = f.manager_id
       WHERE ${VISIBLE} ORDER BY runs DESC, f.name`
    )
    .all(teamOf(viewer)) as unknown as (FactoryRow & Record<"runs" | "succeeded" | "failed" | "queued" | "up" | "down", number>)[];
  return rows.map(({ runs, succeeded, failed, queued, up, down, ...r }) => ({
    ...toFactory(r),
    stats: { runs, succeeded, failed, queued, up, down },
  }));
}

export function getFactory(viewer: User, idOrSlug: string): Factory | undefined {
  const row = db
    .prepare(
      `SELECT f.*, u.name AS manager_name, v.instructions FROM factories f
       JOIN users u ON u.id = f.manager_id
       JOIN factory_versions v ON v.factory_id = f.id AND v.version = f.current_version
       WHERE (f.id = ? OR f.slug = ?) AND ${VISIBLE}`
    )
    .get(idOrSlug, idOrSlug, teamOf(viewer)) as FactoryRow | undefined;
  return row && toFactory(row);
}

export function matchFactories(viewer: User, task: string, limit = 3) {
  return listFactories(viewer)
    .filter((f) => f.status === "active")
    .map((f) => {
      const score = scoreFactory(task, f);
      return { factory: f, score, autoRoute: score >= AUTO_ROUTE_THRESHOLD };
    })
    .filter((m) => m.score >= 0.2)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

/* ───────────── lifecycle ───────────── */

export interface FactoryInput {
  name: string;
  description: string;
  instructions: string;
  triggers: string[];
  visibility: "team" | "org";
  status?: FactoryStatus;
}

export function createFactory(manager: User, input: FactoryInput): Factory {
  let slug = slugify(input.name, "factory");
  for (let n = 2; db.prepare("SELECT 1 FROM factories WHERE slug = ?").get(slug); n++) slug = `${slugify(input.name)}-${n}`;
  const id = randomUUID();
  db.exec("BEGIN");
  try {
    db.prepare(
      `INSERT INTO factories (id, slug, name, description, team, visibility, manager_id, triggers, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(id, slug, input.name, input.description, teamOf(manager), input.visibility, manager.id, JSON.stringify(input.triggers), input.status ?? "active");
    db.prepare("INSERT INTO factory_versions (factory_id, version, instructions, changelog, author_id) VALUES (?, 1, ?, 'Initial version', ?)").run(
      id,
      input.instructions,
      manager.id
    );
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
  recordEvent(manager, "factory.created", { name: input.name, slug }, input.visibility === "org" ? "org" : "team");
  return getFactory(manager, id)!;
}

/** Ship a new version of the instructions. Only the manager can, which is the point. */
export function publishVersion(editor: User, factoryId: string, instructions: string, changelog: string, triggers?: string[]) {
  const f = getFactory(editor, factoryId);
  if (!f) throw new Error("Factory not found");
  if (f.manager_id !== editor.id) throw new Error("Only the factory's manager can publish a new version");
  const version = f.current_version + 1;
  db.prepare("INSERT INTO factory_versions (factory_id, version, instructions, changelog, author_id) VALUES (?, ?, ?, ?, ?)").run(
    f.id,
    version,
    instructions,
    changelog,
    editor.id
  );
  db.prepare(
    "UPDATE factories SET current_version = ?, triggers = COALESCE(?, triggers), updated_at = datetime('now') WHERE id = ?"
  ).run(version, triggers ? JSON.stringify(triggers) : null, f.id);
  recordEvent(editor, "factory.versioned", { name: f.name, slug: f.slug, version, changelog });
  return version;
}

export function requestRun(requester: User, factoryId: string, input: string, via?: string): FactoryRun {
  const f = getFactory(requester, factoryId);
  if (!f) throw new Error("Factory not found");
  if (f.status !== "active") throw new Error(`${f.name} is ${f.status}`);
  const id = randomUUID();
  db.prepare("INSERT INTO factory_runs (id, factory_id, version, requester_id, via, input) VALUES (?, ?, ?, ?, ?, ?)").run(
    id,
    f.id,
    f.current_version,
    requester.id,
    via ?? null,
    input
  );
  recordEvent(requester, "factory.requested", { name: f.name, slug: f.slug, run: id, via });
  return getRun(id)!;
}

export function getRun(id: string): FactoryRun | undefined {
  return db
    .prepare("SELECT r.*, u.name AS requester_name FROM factory_runs r JOIN users u ON u.id = r.requester_id WHERE r.id = ?")
    .get(id) as FactoryRun | undefined;
}

export function listRuns(viewer: User, factoryId: string, limit = 25): FactoryRun[] {
  const f = getFactory(viewer, factoryId);
  if (!f) return [];
  return db
    .prepare(
      "SELECT r.*, u.name AS requester_name FROM factory_runs r JOIN users u ON u.id = r.requester_id WHERE r.factory_id = ? ORDER BY r.created_at DESC LIMIT ?"
    )
    .all(f.id, limit) as unknown as FactoryRun[];
}

/** Workers (the factory's own agent runtime) claim the oldest queued run atomically. */
export function claimRun(factoryId: string): (FactoryRun & { instructions: string }) | undefined {
  const row = db
    .prepare(
      `UPDATE factory_runs SET status = 'running'
       WHERE id = (SELECT id FROM factory_runs WHERE factory_id = ? AND status = 'queued' ORDER BY created_at LIMIT 1)
       RETURNING *`
    )
    .get(factoryId) as FactoryRun | undefined;
  if (!row) return undefined;
  const v = db.prepare("SELECT instructions FROM factory_versions WHERE factory_id = ? AND version = ?").get(factoryId, row.version) as {
    instructions: string;
  };
  return { ...row, instructions: v.instructions };
}

export function completeRun(runId: string, result: { output?: string; error?: string }) {
  db.prepare(
    "UPDATE factory_runs SET status = ?, output = ?, error = ?, completed_at = datetime('now') WHERE id = ? AND status IN ('queued','running')"
  ).run(result.error ? "failed" : "succeeded", result.output ?? null, result.error ?? null, runId);
}

/** Requesters rate results; managers (or an improver agent) use this to decide what to change. */
export function rateRun(viewer: User, runId: string, rating: -1 | 1, feedback?: string) {
  const res = db
    .prepare("UPDATE factory_runs SET rating = ?, feedback = ? WHERE id = ? AND requester_id = ?")
    .run(rating, feedback ?? null, runId, viewer.id);
  if (!res.changes) throw new Error("Run not found");
}
