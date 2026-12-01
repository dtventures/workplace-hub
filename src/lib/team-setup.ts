import "server-only";
import { db } from "./db";
import { templateFor, type TemplateWorkflow } from "./team-templates";
import { createSkill, listSkills } from "./skills";
import { createWorkflow, listWorkflows, type WorkflowInput } from "./workflows";
import { listTeammates, recordEvent, teamOf, type User } from "./repo";
import type { StreamSetting } from "./connectors/types";

/**
 * Sets a new joiner's hub up from their team: the team template (by team name) plus what
 * teammates already use. Runs when they save their profile and again when they finish onboarding.
 */

export interface ToolRecommendation {
  connectorId: string;
  teammates: number;
  recommended: boolean;
}

export function recommendedTools(user: User): ToolRecommendation[] {
  const template = templateFor(user.team);
  const rows = db
    .prepare(
      `SELECT c.connector_id, COUNT(*) AS n FROM connections c JOIN users u ON u.id = c.user_id
       WHERE u.id != ? GROUP BY c.connector_id`
    )
    .all(user.id) as { connector_id: string; n: number }[];
  // Only count teammates (team is a free-text field, compared by slug).
  const mates = new Set(listTeammates(user).filter((u) => u.id !== user.id).map((u) => u.id));
  const byTool: Record<string, number> = {};
  if (mates.size) {
    const all = db.prepare("SELECT user_id, connector_id FROM connections").all() as { user_id: string; connector_id: string }[];
    for (const r of all) if (mates.has(r.user_id)) byTool[r.connector_id] = (byTool[r.connector_id] ?? 0) + 1;
  }
  const ids = new Set([...template.tools, ...rows.map((r) => r.connector_id)]);
  return [...ids]
    .map((id) => ({ connectorId: id, teammates: byTool[id] ?? 0, recommended: template.tools.includes(id) || (byTool[id] ?? 0) > 0 }))
    .filter((r) => r.recommended)
    .sort((a, b) => b.teammates - a.teammates || template.tools.indexOf(a.connectorId) - template.tools.indexOf(b.connectorId));
}

/** Default sharing for a tool, adjusted for the team (e.g. Sales shares calendars with the team). */
export function teamSharingDefaults(user: User, connectorId: string): Record<string, StreamSetting> {
  const t = templateFor(user.team).sharing ?? {};
  return Object.fromEntries(
    Object.entries(t)
      .filter(([k]) => k.startsWith(`${connectorId}:`))
      .map(([k, v]) => [k.split(":")[1], v])
  );
}

/** Make sure the team's starter skills exist. The first person on the team to onboard owns them. */
export function ensureTeamSkills(user: User): number {
  const template = templateFor(user.team);
  const have = new Set(listSkills(user).map((s) => s.name.toLowerCase()));
  let created = 0;
  for (const s of template.skills) {
    if (have.has(s.name.toLowerCase())) continue;
    createSkill(user, { ...s, visibility: "team" });
    created++;
  }
  return created;
}

export function workflowFromTemplate(user: User, w: TemplateWorkflow): WorkflowInput {
  const skill = w.skill ? listSkills(user).find((s) => s.name === w.skill) : undefined;
  return {
    name: w.name,
    description: w.description,
    trigger:
      w.trigger.type === "schedule"
        ? { type: "schedule", schedule: { freq: w.trigger.freq, time: w.trigger.time, day: w.trigger.day, tz: user.timezone || "UTC" } }
        : { type: "event", event: w.trigger.event },
    steps: [{ skillId: skill?.id, prompt: w.prompt.replace("<team>", teamOf(user)) }],
    visibility: "private",
    origin: `team:${w.key}`,
  };
}

/** Turn on the team's starter workflows for a new joiner. They can pause any of them. */
export function enableTeamWorkflows(user: User): number {
  const template = templateFor(user.team);
  const existing = new Set(listWorkflows(user).filter((w) => w.owner_id === user.id).map((w) => w.origin));
  let n = 0;
  for (const w of template.workflows) {
    if (existing.has(`team:${w.key}`)) continue;
    createWorkflow(user, workflowFromTemplate(user, w));
    db.prepare("INSERT OR REPLACE INTO suggestion_state (user_id, key, status) VALUES (?, ?, 'accepted')").run(user.id, `team:${w.key}`);
    n++;
  }
  return n;
}

export function setUpHubForTeam(user: User) {
  const skills = ensureTeamSkills(user);
  const workflows = enableTeamWorkflows(user);
  recordEvent(user, "hub.set_up", { template: templateFor(user.team).label, skills, workflows });
  return { template: templateFor(user.team), skills, workflows };
}
