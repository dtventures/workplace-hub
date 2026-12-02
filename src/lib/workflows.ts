import "server-only";
import { randomUUID } from "node:crypto";
import { db } from "./db";
import { describeSchedule, nextRun, type Schedule } from "./schedule";
import { eventById } from "./events-catalog";
import { getRun, getSkill, requestRun, visibleOutput, type SkillRun } from "./skills";
import { filesForRun, type DriveFile } from "./drive";
import { getUser, recordEvent, teamOf, type User } from "./repo";
import { saveToMemory } from "./memory";

/**
 * Workflows: a trigger plus steps.
 *   schedule  "Weekdays at 9:00 AM"           (fired by the scheduler in instrumentation.ts)
 *   event     "When a PR is assigned to you"  (fired by intake when matching items arrive)
 * Each step either runs a shared skill, or, with no skill, drops a task into the owner's
 * agent inbox (people/<handle>/inbox/workflows) for their personal agent to pick up.
 */

export interface WorkflowStep {
  skillId?: string;
  /** Instruction for the run; {{title}}, {{body}}, {{url}} are filled from the triggering item. */
  prompt: string;
}

export interface Workflow {
  id: string;
  owner_id: string;
  owner_name?: string;
  team: string;
  visibility: "private" | "team";
  name: string;
  description: string;
  trigger_type: "schedule" | "event";
  schedule: Schedule | null;
  event: string | null;
  steps: WorkflowStep[];
  status: "active" | "paused";
  origin: string;
  next_run_at: string | null;
  last_run_at: string | null;
  created_at: string;
  runs?: number;
  /** Human description of the trigger. */
  trigger_label?: string;
  skill_names?: string[];
}

type Row = Omit<Workflow, "schedule" | "steps"> & { schedule: string | null; steps: string };

function hydrate(r: Row, viewer: User): Workflow {
  const schedule = r.schedule ? (JSON.parse(r.schedule) as Schedule) : null;
  const steps = JSON.parse(r.steps) as WorkflowStep[];
  return {
    ...r,
    schedule,
    steps,
    trigger_label: schedule ? describeSchedule(schedule) : `When ${lowerFirst(eventById(r.event ?? "")?.label ?? r.event ?? "")}`,
    skill_names: steps.map((s) => (s.skillId ? getSkill(viewer, s.skillId)?.name ?? "Missing skill" : "Your agent")),
  };
}
const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

export function listWorkflows(viewer: User): Workflow[] {
  const rows = db
    .prepare(
      `SELECT w.*, u.name AS owner_name, (SELECT COUNT(*) FROM workflow_runs r WHERE r.workflow_id = w.id) AS runs
       FROM workflows w JOIN users u ON u.id = w.owner_id
       WHERE w.owner_id = ? OR (w.visibility = 'team' AND w.team = ?)
       ORDER BY w.owner_id = ? DESC, w.created_at DESC`
    )
    .all(viewer.id, teamOf(viewer), viewer.id) as unknown as Row[];
  return rows.map((r) => hydrate(r, viewer));
}

export interface WorkflowInput {
  name: string;
  description: string;
  trigger: { type: "schedule"; schedule: Schedule } | { type: "event"; event: string };
  steps: WorkflowStep[];
  visibility: "private" | "team";
  origin?: string;
}

export function createWorkflow(owner: User, input: WorkflowInput): Workflow {
  if (input.trigger.type === "event" && !eventById(input.trigger.event)) throw new Error("Unknown event");
  if (!input.steps.length) throw new Error("A workflow needs at least one step");
  const id = randomUUID();
  const next = input.trigger.type === "schedule" ? nextRun(input.trigger.schedule).toISOString() : null;
  db.prepare(
    `INSERT INTO workflows (id, owner_id, team, visibility, name, description, trigger_type, schedule, event, steps, origin, next_run_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    owner.id,
    teamOf(owner),
    input.visibility,
    input.name,
    input.description,
    input.trigger.type,
    input.trigger.type === "schedule" ? JSON.stringify(input.trigger.schedule) : null,
    input.trigger.type === "event" ? input.trigger.event : null,
    JSON.stringify(input.steps),
    input.origin ?? "user",
    next
  );
  recordEvent(owner, "workflow.created", { name: input.name });
  return listWorkflows(owner).find((w) => w.id === id)!;
}

export function setWorkflowStatus(owner: User, id: string, status: "active" | "paused") {
  const row = db.prepare("SELECT * FROM workflows WHERE id = ? AND owner_id = ?").get(id, owner.id) as Row | undefined;
  if (!row) throw new Error("Workflow not found");
  const next = status === "active" && row.schedule ? nextRun(JSON.parse(row.schedule)).toISOString() : row.next_run_at;
  db.prepare("UPDATE workflows SET status = ?, next_run_at = ? WHERE id = ?").run(status, next, id);
}

export function deleteWorkflow(owner: User, id: string) {
  db.prepare("DELETE FROM workflows WHERE id = ? AND owner_id = ?").run(id, owner.id);
}

const fill = (tpl: string, vars: Record<string, string | undefined>) =>
  tpl.replace(/\{\{(\w+)\}\}/g, (_, k) => vars[k] ?? "").replace(/\s+/g, " ").trim();

/** Run every step once. Returns the skill run ids it queued. */
export function runWorkflow(w: Pick<Workflow, "id" | "owner_id" | "name" | "steps">, cause: string, vars: Record<string, string | undefined> = {}) {
  const owner = getUser(w.owner_id);
  if (!owner) return [];
  const runId = randomUUID();
  db.prepare("INSERT INTO workflow_runs (id, workflow_id, cause) VALUES (?, ?, ?)").run(runId, w.id, cause);
  const ids: string[] = [];
  const tasks: string[] = [];
  for (const step of w.steps) {
    const input = fill(step.prompt, vars);
    if (step.skillId) {
      try {
        ids.push(requestRun(owner, step.skillId, input, `workflow: ${w.name}`, runId).id);
        continue;
      } catch {
        // Skill removed or paused: fall back to the owner's agent so the work isn't lost.
      }
    }
    const saved = saveToMemory(owner, {
      visibility: "private",
      location: inboxOf(owner),
      source: "agent",
      connectorId: "workflow",
      externalId: randomUUID(),
      kind: "task",
      refs: { status: "Todo", assignee: "me" },
      title: `${w.name}: ${input.slice(0, 120)}`,
      body: input,
      author: "Workflow",
      occurredAt: new Date().toISOString(),
      meta: { workflowId: w.id, workflowRunId: runId },
    });
    tasks.push(saved.id);
  }
  db.prepare("UPDATE workflow_runs SET skill_run_ids = ?, task_entry_ids = ? WHERE id = ?").run(JSON.stringify(ids), JSON.stringify(tasks), runId);
  db.prepare("UPDATE workflows SET last_run_at = datetime('now') WHERE id = ?").run(w.id);
  recordEvent(owner, "workflow.ran", { name: w.name, cause, workflow: w.id });
  return ids;
}

const inboxOf = (owner: Pick<User, "handle">) => `people/${owner.handle}/inbox/workflows`;

/**
 * A skill run that a workflow started has a result the owner may see (it finished, and passed
 * review if the skill needs one). Save it to the owner's Memory inbox so their agent and search
 * find it, and tell them.
 */
export function deliverWorkflowResult(skillRunId: string) {
  const run = getRun(skillRunId);
  if (!run?.workflow_run_id || run.status === "queued" || run.status === "running") return;
  const wf = db
    .prepare("SELECT w.id, w.name, w.owner_id FROM workflow_runs r JOIN workflows w ON w.id = r.workflow_id WHERE r.id = ?")
    .get(run.workflow_run_id) as { id: string; name: string; owner_id: string } | undefined;
  const owner = wf && getUser(wf.owner_id);
  if (!wf || !owner) return;
  const skill = getSkill(owner, run.skill_id);
  saveToMemory(owner, {
    visibility: "private",
    location: inboxOf(owner),
    source: "agent",
    connectorId: "workflow",
    externalId: `result:${run.id}`,
    kind: "document",
    title: `${wf.name}: ${run.status === "failed" ? "failed" : "result"} from ${skill?.name ?? "a skill"}`,
    body: run.status === "failed" ? `The run failed: ${run.error ?? "no details"}` : (run.output ?? ""),
    author: skill ? `${skill.name} skill` : "Workflow",
    occurredAt: new Date().toISOString(),
    meta: { workflowId: wf.id, workflowRunId: run.workflow_run_id, skillRunId: run.id },
  });
  recordEvent(owner, "workflow.result_ready", { name: wf.name, workflow: wf.id, skill: skill?.name, failed: run.status === "failed" });
}

export interface WorkflowRunView {
  id: string;
  cause: string;
  created_at: string;
  steps: (
    | {
        kind: "skill";
        run_id: string;
        skill_name: string;
        skill_slug: string | null;
        status: SkillRun["status"];
        review_status: SkillRun["review_status"];
        output: string | null;
        error: string | null;
        completed_at: string | null;
        files: DriveFile[];
      }
    | { kind: "agent"; entry_id: string; title: string; object_id: string | null }
  )[];
}

export function getWorkflow(viewer: User, id: string): Workflow | undefined {
  return listWorkflows(viewer).find((w) => w.id === id);
}

/** Every run of a workflow, newest first, with what each step produced. */
export function listWorkflowRuns(viewer: User, workflowId: string, limit = 30): WorkflowRunView[] {
  const w = getWorkflow(viewer, workflowId);
  if (!w) return [];
  const rows = db
    .prepare("SELECT * FROM workflow_runs WHERE workflow_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?")
    .all(w.id, limit) as { id: string; cause: string; created_at: string; skill_run_ids: string; task_entry_ids: string }[];
  const mine = w.owner_id === viewer.id;
  return rows.map((r) => {
    const steps: WorkflowRunView["steps"] = [];
    for (const runId of JSON.parse(r.skill_run_ids) as string[]) {
      const run = getRun(runId);
      if (!run) continue;
      const skill = getSkill(viewer, run.skill_id);
      steps.push({
        kind: "skill",
        run_id: run.id,
        skill_name: skill?.name ?? "Removed skill",
        skill_slug: skill?.slug ?? null,
        status: run.status,
        review_status: run.review_status,
        output: mine && skill ? visibleOutput(viewer, run, skill) : null,
        error: mine ? run.error : null,
        completed_at: run.completed_at,
        files: mine && (!run.review_status || run.review_status === "approved") ? filesForRun(run.id) : [],
      });
    }
    if (mine)
      for (const entryId of JSON.parse(r.task_entry_ids || "[]") as string[]) {
        const e = db
          .prepare(
            "SELECT e.title, (SELECT object_id FROM entry_objects eo WHERE eo.entry_id = e.id AND eo.role = 'record' LIMIT 1) AS object_id FROM entries e WHERE e.id = ?"
          )
          .get(entryId) as { title: string; object_id: string | null } | undefined;
        if (e) steps.push({ kind: "agent", entry_id: entryId, title: e.title, object_id: e.object_id });
      }
    return { id: r.id, cause: r.cause, created_at: r.created_at, steps };
  });
}

/** Scheduler tick: run every active scheduled workflow that's due, then book its next run. */
export function runDueWorkflows(now = new Date()): number {
  const due = db
    .prepare("SELECT * FROM workflows WHERE status = 'active' AND trigger_type = 'schedule' AND next_run_at <= ?")
    .all(now.toISOString()) as unknown as Row[];
  for (const r of due) {
    const schedule = JSON.parse(r.schedule!) as Schedule;
    db.prepare("UPDATE workflows SET next_run_at = ? WHERE id = ?").run(nextRun(schedule, now).toISOString(), r.id);
    runWorkflow({ ...r, steps: JSON.parse(r.steps) }, describeSchedule(schedule));
  }
  return due.length;
}

/** Intake calls this for each new item. Runs the owner's active workflows listening for that event. */
export function fireEvent(owner: User, eventId: string, vars: Record<string, string | undefined>) {
  const rows = db
    .prepare("SELECT * FROM workflows WHERE status = 'active' AND trigger_type = 'event' AND event = ? AND owner_id = ?")
    .all(eventId, owner.id) as unknown as Row[];
  for (const r of rows) runWorkflow({ ...r, steps: JSON.parse(r.steps) }, `${eventById(eventId)?.label ?? eventId}: ${vars.title ?? ""}`, vars);
  return rows.length;
}

/** Team-wide hub events (knowledge saved, member joined) fire for everyone on the team. */
export function fireTeamEvent(team: string, eventId: string, vars: Record<string, string | undefined>, exceptUserId?: string) {
  const rows = db
    .prepare("SELECT * FROM workflows WHERE status = 'active' AND trigger_type = 'event' AND event = ? AND team = ? AND owner_id != ?")
    .all(eventId, team, exceptUserId ?? "") as unknown as Row[];
  for (const r of rows) runWorkflow({ ...r, steps: JSON.parse(r.steps) }, `${eventById(eventId)?.label}: ${vars.title ?? ""}`, vars);
}
