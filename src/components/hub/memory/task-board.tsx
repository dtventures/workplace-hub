import Link from "next/link";
import { CalendarDays, User } from "lucide-react";
import type { MemoryObject } from "@/lib/memory";

/** Tasks as a board, one column per status. Statuses from different tools are folded together. */
const COLUMNS = [
  { id: "backlog", label: "Backlog", match: /backlog|icebox|triage/i },
  { id: "todo", label: "To do", match: /todo|to do|open|new|selected/i },
  {
    id: "progress",
    label: "In progress",
    match: /progress|doing|started|active/i,
  },
  { id: "review", label: "In review", match: /review|qa|testing/i },
  { id: "done", label: "Done", match: /done|closed|merged|complete|resolved/i },
];

export const columnOf = (status?: string) =>
  COLUMNS.find((c) => status && c.match.test(status))?.id ?? "todo";

function due(d?: string) {
  if (!d) return null;
  const days = Math.round(
    (new Date(d + "T00:00:00").getTime() - Date.now()) / 864e5,
  );
  const label =
    days < 0
      ? `${-days}d overdue`
      : days === 0
        ? "Due today"
        : days === 1
          ? "Due tomorrow"
          : `Due in ${days}d`;
  return { label, late: days < 0, soon: days >= 0 && days <= 3 };
}

export function TaskBoard({
  tasks,
  me,
}: {
  tasks: MemoryObject[];
  me: string;
}) {
  return (
    <div className="-mx-4 overflow-x-auto px-4 pb-2" data-testid="task-board">
      <div className="grid min-w-[880px] grid-cols-5 gap-3">
        {COLUMNS.map((col) => {
          const list = tasks.filter((t) => columnOf(t.props.status) === col.id);
          return (
            <section
              key={col.id}
              className="bg-muted/50 flex flex-col gap-2 rounded-xl p-2"
              data-column={col.id}
            >
              <h3 className="flex items-center justify-between px-1.5 pt-1 text-xs font-medium">
                {col.label}{" "}
                <span className="text-muted-foreground tabular-nums">
                  {list.length}
                </span>
              </h3>
              {list.map((t) => {
                const d = due(t.props.due);
                return (
                  <Link
                    key={t.id}
                    href={`/hub/memory/${t.id}`}
                    className="bg-card hover:border-foreground/20 space-y-2 rounded-lg border p-3 text-sm shadow-xs transition-colors"
                    data-testid="task-card"
                  >
                    <div className="leading-snug font-medium">{t.title}</div>
                    <div className="text-muted-foreground flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
                      {t.props.assignee && (
                        <span
                          className={`inline-flex items-center gap-1 ${t.props.assignee === me ? "text-foreground font-medium" : ""}`}
                        >
                          <User className="size-3" />{" "}
                          {t.props.assignee === me ? "You" : t.props.assignee}
                        </span>
                      )}
                      {d && col.id !== "done" && (
                        <span
                          className={`inline-flex items-center gap-1 ${d.late ? "text-destructive" : d.soon ? "text-amber-600 dark:text-amber-400" : ""}`}
                        >
                          <CalendarDays className="size-3" /> {d.label}
                        </span>
                      )}
                      {t.props.source && <span>{t.props.source}</span>}
                    </div>
                  </Link>
                );
              })}
              {!list.length && (
                <p className="text-muted-foreground px-1.5 py-3 text-xs">
                  Nothing here
                </p>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
