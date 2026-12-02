import "server-only";
import { randomUUID } from "node:crypto";
import { db } from "./db";
import { slugify } from "./routing";
import { recordEvent, teamOf, type User } from "./repo";

/**
 * Skills are shared agents that run as central infrastructure.
 *
 * Personal agents don't run their own copy of a procedure (where it can break invisibly on
 * someone's laptop). They send a request here. The skill's manager, a person or an agent,
 * sees every run, its inputs, outputs, failures and feedback, and ships a new version of the
 * instructions centrally. That loop is what lets the work improve itself over time.
 *
 * The agent-facing flow:
 *   1. User asks their agent for a task. Agent calls matchSkills(task).
 *   2. Confident match: agent routes the task to that skill with requestRun().
 *   3. No match: agent does the task itself and asks "make this a skill?"; on yes it calls
 *      createSkill() with the procedure it followed, so the next request is routed.
 *
 * Execution is pluggable: runs are queued here and claimed by a worker (claimRun/completeRun).
 */

export type SkillStatus = "draft" | "active" | "paused";

export interface Skill {
  id: string;
  slug: string;
  name: string;
  description: string;
  team: string;
  visibility: "team" | "org";
  manager_id: string;
  manager_name?: string;
  triggers: string[];
  tools: string[];
  current_version: number;
  status: SkillStatus;
  created_at: string;
  updated_at: string;
  /** When on, the manager approves each result before the requester sees it. */
  review_required: boolean;
  instructions?: string;
  stats?: { runs: number; succeeded: number; failed: number; queued: number; up: number; down: number };
}

export interface SkillRun {
  id: string;
  skill_id: string;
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
  workflow_run_id: string | null;
  review_status: "pending" | "approved" | "changes_requested" | null;
  review_note: string | null;
  reviewed_by: string | null;
}

type SkillRow = Omit<Skill, "triggers" | "tools" | "review_required"> & { triggers: string; tools: string; review_required: number };
const toSkill = (r: SkillRow): Skill => ({ ...r, triggers: JSON.parse(r.triggers), tools: JSON.parse(r.tools || "[]"), review_required: Boolean(r.review_required) });

const VISIBLE = "(f.visibility = 'org' OR f.team = ?)";

import { scoreSkill } from "./matching";
import { AUTO_ROUTE_THRESHOLD } from "./matching-threshold";

export { AUTO_ROUTE_THRESHOLD };

/* ───────────── queries ───────────── */

export function listSkills(viewer: User): Skill[] {
  const rows = db
    .prepare(
      `SELECT f.*, u.name AS manager_name,
         (SELECT COUNT(*) FROM skill_runs r WHERE r.skill_id = f.id) AS runs,
         (SELECT COUNT(*) FROM skill_runs r WHERE r.skill_id = f.id AND r.status = 'succeeded') AS succeeded,
         (SELECT COUNT(*) FROM skill_runs r WHERE r.skill_id = f.id AND r.status = 'failed') AS failed,
         (SELECT COUNT(*) FROM skill_runs r WHERE r.skill_id = f.id AND r.status IN ('queued','running')) AS queued,
         (SELECT COUNT(*) FROM skill_runs r WHERE r.skill_id = f.id AND r.rating = 1) AS up,
         (SELECT COUNT(*) FROM skill_runs r WHERE r.skill_id = f.id AND r.rating = -1) AS down
       FROM skills f JOIN users u ON u.id = f.manager_id
       WHERE ${VISIBLE} ORDER BY runs DESC, f.name`
    )
    .all(teamOf(viewer)) as unknown as (SkillRow & Record<"runs" | "succeeded" | "failed" | "queued" | "up" | "down", number>)[];
  return rows.map(({ runs, succeeded, failed, queued, up, down, ...r }) => ({
    ...toSkill(r),
    stats: { runs, succeeded, failed, queued, up, down },
  }));
}

export function getSkill(viewer: User, idOrSlug: string): Skill | undefined {
  const row = db
    .prepare(
      `SELECT f.*, u.name AS manager_name, v.instructions FROM skills f
       JOIN users u ON u.id = f.manager_id
       JOIN skill_versions v ON v.skill_id = f.id AND v.version = f.current_version
       WHERE (f.id = ? OR f.slug = ?) AND ${VISIBLE}`
    )
    .get(idOrSlug, idOrSlug, teamOf(viewer)) as SkillRow | undefined;
  return row && toSkill(row);
}

export function matchSkills(viewer: User, task: string, limit = 3) {
  return listSkills(viewer)
    .filter((f) => f.status === "active")
    .map((f) => {
      const score = scoreSkill(task, f);
      return { skill: f, score, autoRoute: score >= AUTO_ROUTE_THRESHOLD };
    })
    .filter((m) => m.score >= 0.2)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

/* ───────────── lifecycle ───────────── */

export interface SkillInput {
  name: string;
  description: string;
  instructions: string;
  triggers: string[];
  tools?: string[];
  visibility: "team" | "org";
  status?: SkillStatus;
}

export function createSkill(manager: User, input: SkillInput): Skill {
  let slug = slugify(input.name, "skill");
  for (let n = 2; db.prepare("SELECT 1 FROM skills WHERE slug = ?").get(slug); n++) slug = `${slugify(input.name)}-${n}`;
  const id = randomUUID();
  db.exec("BEGIN");
  try {
    db.prepare(
      `INSERT INTO skills (id, slug, name, description, team, visibility, manager_id, triggers, status, tools)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      slug,
      input.name,
      input.description,
      teamOf(manager),
      input.visibility,
      manager.id,
      JSON.stringify(input.triggers),
      input.status ?? "active",
      JSON.stringify(input.tools ?? [])
    );
    db.prepare("INSERT INTO skill_versions (skill_id, version, instructions, changelog, author_id) VALUES (?, 1, ?, 'Initial version', ?)").run(
      id,
      input.instructions,
      manager.id
    );
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
  recordEvent(manager, "skill.created", { name: input.name, slug }, input.visibility === "org" ? "org" : "team");
  return getSkill(manager, id)!;
}

/** Ship a new version of the instructions. Only the manager can, which is the point. */
export function publishVersion(
  editor: User,
  skillId: string,
  instructions: string,
  changelog: string,
  triggers?: string[],
  tools?: string[]
) {
  const f = getSkill(editor, skillId);
  if (!f) throw new Error("Skill not found");
  if (f.manager_id !== editor.id) throw new Error("Only the skill's manager can publish a new version");
  const version = f.current_version + 1;
  db.prepare("INSERT INTO skill_versions (skill_id, version, instructions, changelog, author_id) VALUES (?, ?, ?, ?, ?)").run(
    f.id,
    version,
    instructions,
    changelog,
    editor.id
  );
  db.prepare(
    "UPDATE skills SET current_version = ?, triggers = COALESCE(?, triggers), tools = COALESCE(?, tools), updated_at = datetime('now') WHERE id = ?"
  ).run(version, triggers ? JSON.stringify(triggers) : null, tools ? JSON.stringify(tools) : null, f.id);
  recordEvent(editor, "skill.versioned", { name: f.name, slug: f.slug, version, changelog });
  return version;
}

export interface SkillEdit {
  name: string;
  description: string;
  visibility: "team" | "org";
  status: SkillStatus;
  instructions: string;
  triggers: string[];
  tools: string[];
  changelog?: string;
}

/**
 * Edit a skill in the hub. Name, description, sharing and status change in place; a change to
 * what runs (instructions, triggers or tools) ships as a new version, so every run stays tied to
 * the exact instructions it used. Only the manager can edit.
 */
export function updateSkill(editor: User, skillId: string, input: SkillEdit): { version: number; shipped: boolean } {
  const f = getSkill(editor, skillId);
  if (!f) throw new Error("Skill not found");
  if (f.manager_id !== editor.id) throw new Error("Only the skill's manager can edit it");
  const name = input.name.trim();
  if (!name) throw new Error("Give the skill a name");
  if (!input.instructions.trim()) throw new Error("Add instructions");
  const triggers = [...new Set(input.triggers.map((t) => t.trim()).filter(Boolean))];
  if (!triggers.length) throw new Error("Add at least one request it handles");
  const same = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);
  const changed: string[] = [];
  if (input.instructions.trim() !== (f.instructions ?? "").trim()) changed.push("instructions");
  if (!same(triggers, f.triggers)) changed.push("requests it handles");
  if (!same(input.tools, f.tools)) changed.push("tools");
  db.prepare("UPDATE skills SET name = ?, description = ?, visibility = ?, status = ?, updated_at = datetime('now') WHERE id = ?").run(
    name,
    input.description.trim(),
    input.visibility,
    input.status,
    f.id
  );
  if (!changed.length) {
    recordEvent(editor, "skill.edited", { name, slug: f.slug });
    return { version: f.current_version, shipped: false };
  }
  const note = input.changelog?.trim() || `Updated ${changed.join(", ")}`;
  const version = publishVersion(editor, f.id, input.instructions.trim(), note, triggers, input.tools);
  return { version, shipped: true };
}

export function requestRun(requester: User, skillId: string, input: string, via?: string, workflowRunId?: string): SkillRun {
  const f = getSkill(requester, skillId);
  if (!f) throw new Error("Skill not found");
  if (f.status !== "active") throw new Error(`${f.name} is ${f.status}`);
  const id = randomUUID();
  db.prepare("INSERT INTO skill_runs (id, skill_id, version, requester_id, via, input, workflow_run_id) VALUES (?, ?, ?, ?, ?, ?, ?)").run(
    id,
    f.id,
    f.current_version,
    requester.id,
    via ?? null,
    input,
    workflowRunId ?? null
  );
  recordEvent(requester, "skill.requested", { name: f.name, slug: f.slug, run: id, via });
  return getRun(id)!;
}

export function getRun(id: string): SkillRun | undefined {
  return db
    .prepare("SELECT r.*, u.name AS requester_name FROM skill_runs r JOIN users u ON u.id = r.requester_id WHERE r.id = ?")
    .get(id) as SkillRun | undefined;
}

export function listRuns(viewer: User, skillId: string, limit = 25): SkillRun[] {
  const f = getSkill(viewer, skillId);
  if (!f) return [];
  const rows = db
    .prepare(
      "SELECT r.*, u.name AS requester_name FROM skill_runs r JOIN users u ON u.id = r.requester_id WHERE r.skill_id = ? ORDER BY r.created_at DESC LIMIT ?"
    )
    .all(f.id, limit) as unknown as SkillRun[];
  return rows.map((r) => ({ ...r, output: visibleOutput(viewer, r, f) }));
}

/** Workers (the skill's own agent runtime) claim the oldest queued run atomically. */
export function claimRun(skillId: string): (SkillRun & { instructions: string; tools: string[] }) | undefined {
  const row = db
    .prepare(
      `UPDATE skill_runs SET status = 'running'
       WHERE id = (SELECT id FROM skill_runs WHERE skill_id = ? AND status = 'queued' ORDER BY created_at LIMIT 1)
       RETURNING *`
    )
    .get(skillId) as SkillRun | undefined;
  if (!row) return undefined;
  const v = db.prepare("SELECT instructions FROM skill_versions WHERE skill_id = ? AND version = ?").get(skillId, row.version) as {
    instructions: string;
  };
  const tools = (db.prepare("SELECT tools FROM skills WHERE id = ?").get(skillId) as { tools: string }).tools;
  return { ...row, instructions: v.instructions, tools: JSON.parse(tools) as string[] };
}

/**
 * Record a result. Returns true when it can go to the requester now, false when it waits for
 * the manager's review (skills with review_required).
 */
export function completeRun(runId: string, result: { output?: string; error?: string }): boolean {
  const reviewed = db
    .prepare("SELECT s.review_required FROM skill_runs r JOIN skills s ON s.id = r.skill_id WHERE r.id = ?")
    .get(runId) as { review_required: number } | undefined;
  const hold = Boolean(reviewed?.review_required) && !result.error;
  db.prepare(
    `UPDATE skill_runs SET status = ?, output = ?, error = ?, completed_at = datetime('now'),
       review_status = CASE WHEN ? THEN 'pending' ELSE review_status END
     WHERE id = ? AND status IN ('queued','running')`
  ).run(result.error ? "failed" : "succeeded", result.output ?? null, result.error ?? null, hold ? 1 : 0, runId);
  return !hold;
}

/** The output a viewer may see: results waiting for review are only shown to the skill's manager. */
export function visibleOutput(viewer: User, run: SkillRun, skill: Pick<Skill, "manager_id">): string | null {
  if ((run.review_status === "pending" || run.review_status === "changes_requested") && viewer.id !== skill.manager_id) return null;
  return run.output;
}

export function setReviewRequired(manager: User, skillId: string, on: boolean) {
  const f = getSkill(manager, skillId);
  if (!f || f.manager_id !== manager.id) throw new Error("Only the skill's owner can change review");
  db.prepare("UPDATE skills SET review_required = ? WHERE id = ?").run(on ? 1 : 0, f.id);
}

/**
 * The manager approves a held result (it goes to the requester) or sends it back with a note
 * (the run is queued again and the worker sees the note when it claims it).
 */
export function reviewRun(manager: User, runId: string, decision: "approve" | "send_back", note?: string): SkillRun {
  const run = getRun(runId);
  const f = run && getSkill(manager, run.skill_id);
  if (!run || !f) throw new Error("Run not found");
  if (f.manager_id !== manager.id) throw new Error("Only the skill's owner can review results");
  if (run.review_status !== "pending") throw new Error("This result isn't waiting for review");
  if (decision === "approve")
    db.prepare("UPDATE skill_runs SET review_status = 'approved', reviewed_by = ?, review_note = ? WHERE id = ?").run(manager.id, note ?? null, runId);
  else
    db.prepare(
      "UPDATE skill_runs SET status = 'queued', review_status = 'changes_requested', reviewed_by = ?, review_note = ?, completed_at = NULL WHERE id = ?"
    ).run(manager.id, note || "Please revise.", runId);
  recordEvent(manager, decision === "approve" ? "skill.run_approved" : "skill.run_sent_back", { name: f.name, slug: f.slug, run: runId });
  return getRun(runId)!;
}

export function pendingReviews(manager: User): (SkillRun & { skill_name: string; skill_slug: string })[] {
  return db
    .prepare(
      `SELECT r.*, u.name AS requester_name, s.name AS skill_name, s.slug AS skill_slug FROM skill_runs r
       JOIN skills s ON s.id = r.skill_id JOIN users u ON u.id = r.requester_id
       WHERE s.manager_id = ? AND r.review_status = 'pending' ORDER BY r.completed_at DESC`
    )
    .all(manager.id) as never[];
}

/** Requesters rate results; managers (or an improver agent) use this to decide what to change. */
export function rateRun(viewer: User, runId: string, rating: -1 | 1, feedback?: string) {
  const res = db
    .prepare("UPDATE skill_runs SET rating = ?, feedback = ? WHERE id = ? AND requester_id = ?")
    .run(rating, feedback ?? null, runId, viewer.id);
  if (!res.changes) throw new Error("Run not found");
}

export interface SkillVersion {
  version: number;
  instructions: string;
  changelog: string | null;
  author_name: string | null;
  created_at: string;
}

export function listVersions(viewer: User, skillId: string): SkillVersion[] {
  const s = getSkill(viewer, skillId);
  if (!s) return [];
  return db
    .prepare(
      `SELECT v.version, v.instructions, v.changelog, u.name AS author_name, v.created_at FROM skill_versions v
       LEFT JOIN users u ON u.id = v.author_id WHERE v.skill_id = ? ORDER BY v.version DESC`
    )
    .all(s.id) as unknown as SkillVersion[];
}

/** Find a skill the viewer manages by name, so re-uploading a SKILL.md ships a new version. */
export function findManagedByName(viewer: User, name: string): Skill | undefined {
  return listSkills(viewer).find((s) => s.manager_id === viewer.id && s.name.toLowerCase() === name.toLowerCase());
}
