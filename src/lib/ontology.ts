/**
 * The Memory ontology: a deliberately small set of core object types, the properties each one
 * carries, and the relations between them. Everything that lands in the hub is mapped onto
 * these, so agents can navigate (customer → its projects → their open tasks) instead of reading
 * hundreds of loose items.
 *
 * Start small: add a type only when several teams need it and it has its own identity.
 */

export const OBJECT_TYPES = ["project", "task", "document", "meeting", "plan", "person", "team", "customer"] as const;
export type ObjectType = (typeof OBJECT_TYPES)[number];

export interface PropDef {
  key: string;
  label: string;
  kind?: "text" | "date" | "url" | "status" | "email";
  /** Editable in the hub (on records people create here, or as an override on synced ones). */
  editable?: boolean;
}

export interface TypeDef {
  type: ObjectType;
  label: string;
  singular: string;
  slug: string;
  description: string;
  /** How an object of this type is identified, so the same thing from two tools merges. */
  identity: string;
  props: PropDef[];
}

export const TYPES: Record<ObjectType, TypeDef> = {
  project: {
    type: "project",
    label: "Projects",
    singular: "Project",
    slug: "projects",
    description: "Bodies of work with a goal: a repo, a Linear or Jira project, an initiative.",
    identity: "Project name or repository",
    props: [
      { key: "status", label: "Status", kind: "status", editable: true },
      { key: "source", label: "Source" },
      { key: "url", label: "Link", kind: "url", editable: true },
    ],
  },
  task: {
    type: "task",
    label: "Tasks",
    singular: "Task",
    slug: "tasks",
    description: "Things someone has to do: issues, pull requests, tickets, inbox items.",
    identity: "The issue, PR or ticket it came from",
    props: [
      { key: "status", label: "Status", kind: "status", editable: true },
      { key: "assignee", label: "Assignee" },
      { key: "due", label: "Due", kind: "date", editable: true },
      { key: "source", label: "Source" },
      { key: "url", label: "Link", kind: "url" },
    ],
  },
  document: {
    type: "document",
    label: "Documents",
    singular: "Document",
    slug: "documents",
    description: "Written knowledge: docs, pages, files, runbooks, notes agents saved.",
    identity: "The doc, page or file it came from",
    props: [
      { key: "author", label: "Author" },
      { key: "source", label: "Source" },
      { key: "updated", label: "Updated", kind: "date" },
      { key: "url", label: "Link", kind: "url" },
    ],
  },
  meeting: {
    type: "meeting",
    label: "Meetings",
    singular: "Meeting",
    slug: "meetings",
    description: "Calls and meetings with their notes and transcripts, linked to the projects they were about and the people in them.",
    identity: "Title and date, so the calendar event, recording and notes merge into one meeting",
    props: [
      { key: "date", label: "Date", kind: "date", editable: true },
      { key: "time", label: "Time" },
      { key: "source", label: "Source" },
      { key: "url", label: "Link", kind: "url", editable: true },
    ],
  },
  plan: {
    type: "plan",
    label: "Plans",
    singular: "Plan",
    slug: "plans",
    description: "Quarterly plans and other time periods that projects, tasks, docs and meetings roll up to.",
    identity: "The period, e.g. Q4 2026",
    props: [
      { key: "period", label: "Period" },
      { key: "start", label: "Starts", kind: "date" },
      { key: "end", label: "Ends", kind: "date" },
      { key: "status", label: "Status", kind: "status", editable: true },
    ],
  },
  person: {
    type: "person",
    label: "People",
    singular: "Person",
    slug: "people",
    description: "Teammates and the people you work with outside the company.",
    identity: "Email address, else name",
    props: [
      { key: "role", label: "Role" },
      { key: "email", label: "Email", kind: "email" },
    ],
  },
  team: {
    type: "team",
    label: "Teams",
    singular: "Team",
    slug: "teams",
    description: "Groups of people who own projects and share context.",
    identity: "Team name",
    props: [],
  },
  customer: {
    type: "customer",
    label: "Customers",
    singular: "Customer",
    slug: "customers",
    description: "Companies you sell to or work with, recognized by name or email domain.",
    identity: "Email domain, else company name",
    props: [{ key: "domain", label: "Domain" }],
  },
};

export const typeBySlug = (slug: string): TypeDef | undefined => Object.values(TYPES).find((t) => t.slug === slug);

/**
 * Relations, read as "<from> <label> <to>". `editable` relations can be set by hand in the hub
 * (the rest come from the apps). `access` marks relations that change who can see what, so only
 * admins may set them.
 */
export const RELATIONS = {
  part_of: { from: ["task", "document", "meeting"], to: ["project"], label: "is part of", inverse: "includes", editable: true },
  assigned_to: { from: ["task"], to: ["person"], label: "is assigned to", inverse: "is working on", editable: true },
  dri: { from: ["project", "plan"], to: ["person"], label: "has DRI", inverse: "is DRI for", editable: true },
  reports_to: { from: ["person"], to: ["person"], label: "reports to", inverse: "manages", editable: true },
  member_of: { from: ["person"], to: ["team"], label: "is a member of", inverse: "has members", editable: true, access: true },
  owned_by: { from: ["project"], to: ["team"], label: "is owned by", inverse: "owns", editable: true },
  in_plan: { from: ["project", "task", "document", "meeting"], to: ["plan"], label: "is in", inverse: "contains", editable: true },
  attended_by: { from: ["meeting"], to: ["person"], label: "was attended by", inverse: "attended", editable: true },
  hosted_by: { from: ["meeting"], to: ["person"], label: "was held by", inverse: "held", editable: true },
  for_customer: { from: ["task", "document", "project", "meeting"], to: ["customer"], label: "is for", inverse: "has work", editable: true },
  authored_by: { from: ["document"], to: ["person"], label: "was written by", inverse: "wrote", editable: true },
  mentions: { from: ["task", "document", "meeting"], to: ["person", "customer", "project", "plan"], label: "mentions", inverse: "is mentioned in" },
} as const satisfies Record<
  string,
  { from: readonly ObjectType[]; to: readonly ObjectType[]; label: string; inverse: string; editable?: boolean; access?: boolean }
>;
export type Relation = keyof typeof RELATIONS;

/** Where a record lives and so who can see it. */
export type SpaceRef = "org" | `team:${string}` | `user:${string}` | "attendees";
export const SPACE_HELP: Record<string, string> = {
  org: "General: everyone in the company",
  team: "Teamspace: members of the team",
  user: "Private: only you",
  attendees: "Restricted: only the people in the meeting",
};

/** Ready-made structures for small databases inside a record, so adding order is one click. */
export type ColumnKind = "text" | "longtext" | "number" | "date" | "select" | "checkbox" | "person" | "url" | "autonumber" | "created" | "created_by";
export interface Column {
  key: string;
  label: string;
  kind: ColumnKind;
  options?: string[];
  /** Groups (teamspaces) allowed to read this column. Empty or missing: everyone who sees the table. */
  readers?: string[];
}
export const COLLECTION_TEMPLATES: Record<string, { label: string; description: string; title: string; columns: Column[] }> = {
  drafts: {
    label: "Draft tracker",
    description: "Versions of a doc, numbered and timestamped, so anyone (or their agent) can compare two drafts.",
    title: "Drafts",
    columns: [
      { key: "version", label: "Version", kind: "autonumber" },
      { key: "name", label: "Name", kind: "text" },
      { key: "status", label: "Status", kind: "select", options: ["Draft", "In review", "Final"] },
      { key: "created", label: "Created", kind: "created" },
      { key: "author", label: "Author", kind: "created_by" },
      { key: "changes", label: "What changed", kind: "text" },
      { key: "content", label: "Content", kind: "longtext" },
    ],
  },
  decisions: {
    label: "Decision log",
    description: "What was decided, when, by whom and why.",
    title: "Decisions",
    columns: [
      { key: "decision", label: "Decision", kind: "text" },
      { key: "date", label: "Date", kind: "date" },
      { key: "owner", label: "Owner", kind: "person" },
      { key: "status", label: "Status", kind: "select", options: ["Proposed", "Decided", "Reversed"] },
      { key: "why", label: "Why", kind: "longtext" },
    ],
  },
  checklist: {
    label: "Checklist",
    description: "Steps with an owner and a due date.",
    title: "Checklist",
    columns: [
      { key: "item", label: "Item", kind: "text" },
      { key: "done", label: "Done", kind: "checkbox" },
      { key: "owner", label: "Owner", kind: "person" },
      { key: "due", label: "Due", kind: "date" },
    ],
  },
  blank: {
    label: "Blank table",
    description: "A name and notes. Add the columns you need.",
    title: "Table",
    columns: [
      { key: "name", label: "Name", kind: "text" },
      { key: "notes", label: "Notes", kind: "longtext" },
      { key: "created", label: "Created", kind: "created" },
    ],
  },
};

/** "Q4 2026", "q1-2027", "2027 Q1", "Q3 FY2026" → the canonical quarter, or null. */
export function parseQuarter(s: string): { key: string; title: string; start: string; end: string } | null {
  const m = s.match(/\bQ([1-4])[\s-]*(?:FY\s*)?['’]?(20\d{2})\b/i) ?? s.match(/\b(20\d{2})[\s-]*Q([1-4])\b/i);
  if (!m) return null;
  const [q, y] = /^Q/i.test(m[0]) ? [Number(m[1]), Number(m[2])] : [Number(m[2]), Number(m[1])];
  const startMonth = (q - 1) * 3 + 1;
  const end = new Date(Date.UTC(y, startMonth + 2, 0)).toISOString().slice(0, 10);
  return { key: `q${q}-${y}`, title: `Q${q} ${y}`, start: `${y}-${String(startMonth).padStart(2, "0")}-01`, end };
}

/** Every distinct quarter named in a text. */
export function quartersIn(text: string) {
  const out = new Map<string, NonNullable<ReturnType<typeof parseQuarter>>>();
  const re = /\bQ[1-4][\s-]*(?:FY\s*)?['’]?20\d{2}\b|\b20\d{2}[\s-]*Q[1-4]\b/gi;
  for (const m of text.match(re) ?? []) {
    const q = parseQuarter(m);
    if (q) out.set(q.key, q);
  }
  return [...out.values()];
}

/** Machine-readable schema for agents: what exists and how to walk it. */
export function describeOntology() {
  return {
    types: Object.values(TYPES).map((t) => ({ type: t.type, label: t.label, description: t.description, identity: t.identity, properties: t.props.map((p) => p.key) })),
    relations: Object.entries(RELATIONS).map(([rel, r]) => ({ rel, from: r.from, to: r.to, reads_as: r.label, inverse: r.inverse })),
    navigation: [
      "Jump straight to a record and everything linked to it with GET /api/v1/memory/navigate?to=Q4 2026&types=meeting,document,task (one call; add depth=2 to also pull what its projects link to).",
      "Search with GET /api/v1/memory/search?q= (keyword + vector). Results are objects first, then raw items.",
      "Open an object with GET /api/v1/memory/objects/:id to get its properties, related objects grouped by type, its databases and source items.",
      "List a type with GET /api/v1/memory/objects?type=meeting&q=.",
      "Read a database inside a record with GET /api/v1/memory/databases/:id, and compare two rows (e.g. two drafts) with GET /api/v1/memory/databases/:id/compare?a=1&b=3.",
      "Link records with POST /api/v1/memory/links {from, rel, to}.",
      "Write with POST /api/v1/context; new items are mapped onto these types automatically.",
    ],
    spaces: SPACE_HELP,
    database_templates: Object.entries(COLLECTION_TEMPLATES).map(([id, t]) => ({ id, label: t.label, columns: t.columns.map((c) => `${c.label} (${c.kind})`) })),
  };
}
