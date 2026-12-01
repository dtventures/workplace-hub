/**
 * Event-driven triggers: "when X happens, do Y". Each event maps to new items arriving through
 * a connector stream (or the hub itself), so intake can fire them without extra plumbing.
 */
export interface EventDef {
  id: string;
  label: string;
  /** Connector id, or "hub" for events raised by the hub itself. */
  source: string;
  stream?: string;
  kinds?: string[];
}

export const EVENTS: EventDef[] = [
  { id: "slack.message", label: "A message is posted in one of your Slack channels", source: "slack", stream: "messages" },
  { id: "slack.dm", label: "You get a Slack DM", source: "slack", stream: "dms" },
  { id: "github.pr_assigned", label: "A pull request is assigned to you", source: "github", stream: "work", kinds: ["pull_request"] },
  { id: "github.issue_assigned", label: "A GitHub issue is assigned to you", source: "github", stream: "work", kinds: ["issue"] },
  { id: "google.meeting_added", label: "A meeting is added to your calendar", source: "google", stream: "calendar" },
  { id: "google.doc_edited", label: "A Drive doc you work on changes", source: "google", stream: "drive" },
  { id: "notion.page_updated", label: "A shared Notion page is updated", source: "notion", stream: "pages" },
  { id: "linear.issue_assigned", label: "A Linear issue is assigned to you", source: "linear", stream: "issues" },
  { id: "jira.issue_assigned", label: "A Jira issue is assigned to you", source: "jira", stream: "issues" },
  { id: "hub.knowledge_added", label: "Someone saves knowledge to your team", source: "hub" },
  { id: "hub.member_joined", label: "Someone new joins your team", source: "hub" },
];

export const eventById = (id: string) => EVENTS.find((e) => e.id === id);

/** Which events a newly ingested item fires. */
export function eventsForItem(connectorId: string, stream: string, kind: string): string[] {
  return EVENTS.filter((e) => e.source === connectorId && e.stream === stream && (!e.kinds || e.kinds.includes(kind))).map((e) => e.id);
}
