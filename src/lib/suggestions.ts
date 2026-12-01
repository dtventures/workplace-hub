import "server-only";
import { db } from "./db";
import { templateFor } from "./team-templates";
import { listSkills, matchSkills } from "./skills";
import { listWorkflows, type WorkflowInput } from "./workflows";
import { workflowFromTemplate } from "./team-setup";
import { describeSchedule, type Frequency } from "./schedule";
import { eventById } from "./events-catalog";
import { queryEntries, type User } from "./repo";

/**
 * Workflow suggestions, worked out from what's already in the hub:
 *   1. Your team's template ("Recommended for Engineering teams")
 *   2. What teammates run ("Priya on your team uses this")
 *   3. Recurring meetings on your calendar → prep before each one
 *   4. Skills you keep asking for by hand → put them on a schedule
 * Each has a stable key so accepting or dismissing it sticks.
 */
export interface Suggestion {
  key: string;
  name: string;
  description: string;
  reason: string;
  triggerLabel: string;
  stepLabel: string;
  input: WorkflowInput;
}

const RECURRING = /(stand-?up|weekly|planning|1:1|one on one|retro|review|sync|all-hands|monthly|board|check-?in)/i;

function freqFor(title: string): Frequency {
  if (/stand-?up|daily/i.test(title)) return "weekdays";
  if (/monthly|board/i.test(title)) return "monthly";
  if (/1:1|one on one|biweekly/i.test(title)) return "biweekly";
  return "weekly";
}

function localParts(iso: string, tz: string) {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", hour: "2-digit", minute: "2-digit", day: "numeric", hourCycle: "h23" });
  const p = Object.fromEntries(f.formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return { dow: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(p.weekday), hour: +p.hour, minute: +p.minute, day: +p.day };
}

export function suggestWorkflows(user: User): Suggestion[] {
  const tz = user.timezone || "UTC";
  const state = new Set(
    (db.prepare("SELECT key FROM suggestion_state WHERE user_id = ?").all(user.id) as { key: string }[]).map((r) => r.key)
  );
  const mine = listWorkflows(user).filter((w) => w.owner_id === user.id);
  const myNames = new Set(mine.map((w) => w.name.toLowerCase()));
  const skills = listSkills(user);
  const out: Suggestion[] = [];
  const push = (s: Omit<Suggestion, "triggerLabel" | "stepLabel">) => {
    if (state.has(s.key) || myNames.has(s.name.toLowerCase()) || out.some((o) => o.key === s.key)) return;
    const t = s.input.trigger;
    const step = s.input.steps[0];
    out.push({
      ...s,
      triggerLabel: t.type === "schedule" ? describeSchedule(t.schedule) : `When ${eventById(t.event)?.label.replace(/^./, (c) => c.toLowerCase())}`,
      stepLabel: step.skillId ? `Runs the ${skills.find((k) => k.id === step.skillId)?.name ?? "linked"} skill` : "Sends the task to your agent",
    });
  };

  // 1. Team template
  const template = templateFor(user.team);
  for (const w of template.workflows)
    push({ key: `team:${w.key}`, name: w.name, description: w.description, reason: `Recommended for ${template.label} teams`, input: workflowFromTemplate(user, w) });

  // 2. Teammates' workflows
  for (const w of listWorkflows(user).filter((w) => w.owner_id !== user.id))
    push({
      key: `mate:${w.origin.startsWith("team:") ? w.origin : w.id}`,
      name: w.name,
      description: w.description,
      reason: `${w.owner_name} on your team uses this`,
      input: {
        name: w.name,
        description: w.description,
        trigger: w.schedule ? { type: "schedule", schedule: { ...w.schedule, tz } } : { type: "event", event: w.event! },
        steps: w.steps,
        visibility: "private",
        origin: w.origin,
      },
    });

  // 3. Recurring meetings → prep before each
  const prep = skills.find((s) => /meeting prep/i.test(s.name));
  const meetings = queryEntries(user, { prefix: `people/${user.handle}/calendar`, limit: 100 }).filter((e) => e.kind === "event" && RECURRING.test(e.title));
  for (const m of meetings) {
    const p = localParts(m.occurred_at, tz);
    const mins = Math.max(0, p.hour * 60 + p.minute - 60);
    const freq = freqFor(m.title);
    push({
      key: `meeting:${m.title.toLowerCase()}`,
      name: `Prep for ${m.title}`,
      description: `A brief with the latest context, an hour before ${m.title}`,
      reason: "Recurring meeting on your calendar",
      input: {
        name: `Prep for ${m.title}`,
        description: `A brief with the latest context, an hour before ${m.title}`,
        trigger: {
          type: "schedule",
          schedule: {
            freq,
            day: freq === "monthly" ? Math.min(p.day, 28) : p.dow,
            time: `${String(Math.floor(mins / 60)).padStart(2, "0")}:${String(mins % 60).padStart(2, "0")}`,
            tz,
          },
        },
        steps: [{ skillId: prep?.id, prompt: `Prep me for ${m.title}.` }],
        visibility: "private",
        origin: "suggested:meeting",
      },
    });
  }

  // 4. Skills used by hand again and again → schedule them
  const runs = db
    .prepare(
      `SELECT skill_id, created_at FROM skill_runs WHERE requester_id = ? AND (via IS NULL OR via NOT LIKE 'workflow:%')
       AND created_at >= datetime('now', '-30 days')`
    )
    .all(user.id) as { skill_id: string; created_at: string }[];
  const bySkill = new Map<string, string[]>();
  for (const r of runs) bySkill.set(r.skill_id, [...(bySkill.get(r.skill_id) ?? []), r.created_at]);
  for (const [skillId, times] of bySkill) {
    if (times.length < 3) continue;
    const s = skills.find((k) => k.id === skillId);
    if (!s) continue;
    const parts = times.map((t) => localParts(t + "Z", tz));
    const mode = (xs: number[]) => xs.sort((a, b) => xs.filter((v) => v === b).length - xs.filter((v) => v === a).length)[0];
    const days = new Set(parts.map((p) => p.dow));
    const hour = mode(parts.map((p) => p.hour));
    const freq: Frequency = days.size >= 4 ? "weekdays" : "weekly";
    push({
      key: `repeat:${skillId}`,
      name: `${s.name} on a schedule`,
      description: `You've run ${s.name} ${times.length} times this month. Let it run itself.`,
      reason: `You asked for this ${times.length} times`,
      input: {
        name: `${s.name} on a schedule`,
        description: s.description,
        trigger: { type: "schedule", schedule: { freq, day: mode(parts.map((p) => p.dow)), time: `${String(hour).padStart(2, "0")}:00`, tz } },
        steps: [{ skillId, prompt: (matchSkills(user, s.name)[0]?.skill.triggers[0] ?? s.name) }],
        visibility: "private",
        origin: "suggested:repeat",
      },
    });
  }
  return out;
}

export function setSuggestionState(user: User, key: string, status: "accepted" | "dismissed") {
  db.prepare("INSERT OR REPLACE INTO suggestion_state (user_id, key, status) VALUES (?, ?, ?)").run(user.id, key, status);
}
