import "server-only";
import { randomUUID } from "node:crypto";
import { db } from "./db";
import { describeSchedule, nextRun, type Schedule } from "./schedule";
import { eventById } from "./events-catalog";
import { getSkill, requestRun } from "./skills";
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
  const ids: string[] = [];
  for (const step of w.steps) {
    const input = fill(step.prompt, vars);
    if (step.skillId) {
      try {
        ids.push(requestRun(owner, step.skillId, input, `workflow: ${w.name}`).id);
        continue;
      } catch {
        // Skill removed or paused: fall back to the owner's agent so the work isn't lost.
      }
    }
    saveToMemory(owner, {
      visibility: "private",
      location: `people/${owner.handle}/inbox/workflows`,
      source: "agent",
      connectorId: "workflow",
      externalId: randomUUID(),
      kind: "task",
      refs: { status: "Todo", assignee: "me" },
      title: `${w.name}: ${input.slice(0, 120)}`,
      body: input,
      author: "Workflow",
      occurredAt: new Date().toISOString(),
    });
  }
  db.prepare("INSERT INTO workflow_runs (id, workflow_id, cause, skill_run_ids) VALUES (?, ?, ?, ?)").run(
    randomUUID(),
    w.id,
    cause,
    JSON.stringify(ids)
  );
  db.prepare("UPDATE workflows SET last_run_at = datetime('now') WHERE id = ?").run(w.id);
  recordEvent(owner, "workflow.ran", { name: w.name, cause });
  return ids;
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
