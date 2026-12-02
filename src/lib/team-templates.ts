import type { Frequency } from "./schedule";
import type { StreamSetting } from "./connectors/types";

/**
 * Team templates: what a new joiner's hub starts with, picked from their team name.
 * Teammates' own choices layer on top (see setupForTeam in team-setup.ts).
 */
export interface TemplateSkill {
  name: string;
  description: string;
  instructions: string;
  triggers: string[];
  tools?: string[];
}

export interface TemplateWorkflow {
  key: string;
  name: string;
  description: string;
  trigger: { type: "schedule"; freq: Frequency; time: string; day?: number } | { type: "event"; event: string };
  /** Skill (by template name) each run uses; omitted means the step goes to the owner's agent. */
  skill?: string;
  prompt: string;
}

export interface TeamTemplate {
  id: string;
  label: string;
  match: RegExp;
  tools: string[];
  sharing?: Record<string, StreamSetting>;
  skills: TemplateSkill[];
  workflows: TemplateWorkflow[];
}

const standup: TemplateSkill = {
  name: "Standup summary",
  description: "Summarises what changed since yesterday across your tools",
  instructions:
    "# Standup summary\n\n1. Read the requester's context from the last 24 hours (people/<them>/work, teams/<team>/conversations).\n2. List what moved: merged, shipped, closed, decided.\n3. List what's blocked and who can unblock it.\n4. Keep it under 120 words. Link every item.",
  triggers: ["standup summary", "what did I do yesterday", "daily update"],
  tools: ["memory.search"],
};

const meetingPrep: TemplateSkill = {
  name: "Meeting prep",
  description: "Briefs you before a meeting with the context that matters",
  instructions:
    "# Meeting prep\n\n1. Find the meeting in the requester's calendar.\n2. Pull related docs, threads and open issues mentioning the attendees or topic.\n3. Write a brief: purpose, what's changed since last time, open questions, suggested asks.\n4. Save it to people/<them>/docs/meeting-prep.",
  triggers: ["prep for my meeting", "brief me before", "meeting prep"],
  tools: ["memory.search", "web.search", "memory.save"],
};

export const TEMPLATES: TeamTemplate[] = [
  {
    id: "engineering",
    label: "Engineering",
    match: /eng|platform|infra|backend|frontend|mobile|devops|\bsre\b|\bdata\b|\bml\b|\bai\b|developer/i,
    tools: ["slack", "github", "linear", "google", "notion"],
    skills: [
      standup,
      {
        name: "PR review brief",
        description: "Summarises a pull request and what to look at first",
        instructions:
          "# PR review brief\n\n1. Read the PR description, diff stats and linked issues.\n2. Note risky areas: migrations, auth, concurrency, public APIs.\n3. Suggest the order to review files in.\n4. Post nothing; return the brief to the requester.",
        triggers: ["review this pr", "summarize the pull request", "pr brief"],
      },
    ],
    workflows: [
      { key: "eng-standup", name: "Daily standup summary", description: "A summary of yesterday's work, ready before standup", trigger: { type: "schedule", freq: "weekdays", time: "09:00" }, skill: "Standup summary", prompt: "Summarise my last 24 hours for standup." },
      { key: "eng-pr-brief", name: "Brief me on assigned PRs", description: "When a PR is assigned to you, get a review brief", trigger: { type: "event", event: "github.pr_assigned" }, skill: "PR review brief", prompt: "Brief me on this pull request: {{title}} {{url}}" },
    ],
  },
  {
    id: "design",
    label: "Design",
    match: /design|ux|ui|research|brand|creative/i,
    tools: ["slack", "notion", "google", "linear"],
    skills: [meetingPrep],
    workflows: [
      { key: "design-crit", name: "Weekly design crit prep", description: "Collect what's ready for crit every Thursday", trigger: { type: "schedule", freq: "weekly", day: 4, time: "10:00" }, prompt: "Collect designs and specs updated this week that are ready for critique." },
    ],
  },
  {
    id: "sales",
    label: "Sales",
    match: /sales|account|revenue|bizdev|business development|partnership|gtm|growth/i,
    tools: ["slack", "google", "notion"],
    sharing: { "google:calendar": "team" },
    skills: [
      meetingPrep,
      {
        name: "Account research",
        description: "Researches a company before a first call",
        instructions:
          "# Account research\n\n1. Summarise the company: what they do, size, recent news.\n2. Find any past conversations with them in the hub.\n3. Suggest three discovery questions.\n4. Save to teams/<team>/knowledge/accounts/<company>.",
        triggers: ["research this account", "research the company", "who is this lead"],
        tools: ["web.search", "web.scrape", "memory.search", "memory.save"],
      },
    ],
    workflows: [
      { key: "sales-prep", name: "Prep before customer meetings", description: "When a meeting lands on your calendar, get a brief", trigger: { type: "event", event: "google.meeting_added" }, skill: "Meeting prep", prompt: "Prep me for: {{title}}" },
      { key: "sales-pipeline", name: "Monday pipeline review", description: "Weekly snapshot of open deals and next steps", trigger: { type: "schedule", freq: "weekly", day: 1, time: "08:30" }, prompt: "Summarise my open deals and the next step on each." },
    ],
  },
  {
    id: "support",
    label: "Support",
    match: /support|success|cx|customer|help ?desk|service/i,
    tools: ["slack", "jira", "notion", "google"],
    skills: [],
    workflows: [
      { key: "support-triage", name: "Triage new tickets", description: "When a ticket is assigned to you, draft a first reply from the knowledge base", trigger: { type: "event", event: "jira.issue_assigned" }, prompt: "Draft a first reply for {{title}} using teams/<team>/knowledge." },
    ],
  },
  {
    id: "operations",
    label: "Operations & finance",
    match: /ops|operation|finance|accounting|legal|people|hr|talent|recruit|it\b/i,
    tools: ["slack", "google", "notion", "jira"],
    skills: [],
    workflows: [
      { key: "ops-close", name: "Monthly close checklist", description: "Kick off the close on the 1st of each month", trigger: { type: "schedule", freq: "monthly", day: 1, time: "08:00" }, prompt: "Start the monthly close checklist and list what's outstanding." },
      { key: "ops-newjoiner", name: "Welcome new teammates", description: "When someone joins your team, send them the essentials", trigger: { type: "event", event: "hub.member_joined" }, prompt: "Welcome {{title}} and share the team handbook." },
    ],
  },
];

export const DEFAULT_TEMPLATE: TeamTemplate = {
  id: "general",
  label: "Everyone",
  match: /.*/,
  tools: ["slack", "google", "notion"],
  skills: [meetingPrep],
  workflows: [],
};

export function templateFor(team: string | null | undefined): TeamTemplate {
  return (team && TEMPLATES.find((t) => t.match.test(team))) || DEFAULT_TEMPLATE;
}
