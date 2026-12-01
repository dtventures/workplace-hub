/**
 * The Memory ontology: a deliberately small set of core object types, the properties each one
 * carries, and the relations between them. Everything that lands in the hub is mapped onto
 * these, so agents can navigate (customer → its projects → their open tasks) instead of reading
 * hundreds of loose items.
 *
 * Start small: add a type only when several teams need it and it has its own identity.
 */

export const OBJECT_TYPES = ["project", "task", "document", "person", "team", "customer"] as const;
export type ObjectType = (typeof OBJECT_TYPES)[number];

export interface PropDef {
  key: string;
  label: string;
  kind?: "text" | "date" | "url" | "status" | "email";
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
      { key: "source", label: "Source" },
      { key: "url", label: "Link", kind: "url" },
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
      { key: "status", label: "Status", kind: "status" },
      { key: "assignee", label: "Assignee" },
      { key: "due", label: "Due", kind: "date" },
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

/** Relations, read as "<from> <label> <to>". */
export const RELATIONS = {
  part_of: { from: ["task", "document"], to: ["project"], label: "is part of", inverse: "includes" },
  assigned_to: { from: ["task"], to: ["person"], label: "is assigned to", inverse: "is working on" },
  for_customer: { from: ["task", "document", "project"], to: ["customer"], label: "is for", inverse: "has work" },
  authored_by: { from: ["document"], to: ["person"], label: "was written by", inverse: "wrote" },
  member_of: { from: ["person"], to: ["team"], label: "is a member of", inverse: "has members" },
  owned_by: { from: ["project"], to: ["team"], label: "is owned by", inverse: "owns" },
  mentions: { from: ["task", "document"], to: ["person", "customer", "project"], label: "mentions", inverse: "is mentioned in" },
} as const satisfies Record<string, { from: readonly ObjectType[]; to: readonly ObjectType[]; label: string; inverse: string }>;
export type Relation = keyof typeof RELATIONS;

/** Machine-readable schema for agents: what exists and how to walk it. */
export function describeOntology() {
  return {
    types: Object.values(TYPES).map((t) => ({ type: t.type, label: t.label, description: t.description, identity: t.identity, properties: t.props.map((p) => p.key) })),
    relations: Object.entries(RELATIONS).map(([rel, r]) => ({ rel, from: r.from, to: r.to, reads_as: r.label, inverse: r.inverse })),
    navigation: [
      "Search with GET /api/v1/memory/search?q= (keyword + vector). Results are objects first, then raw items.",
      "Open an object with GET /api/v1/memory/objects/:id to get its properties, related objects and source items.",
      "List a type with GET /api/v1/memory/objects?type=task&q=.",
      "Write with POST /api/v1/context; new items are mapped onto these types automatically.",
    ],
  };
}
