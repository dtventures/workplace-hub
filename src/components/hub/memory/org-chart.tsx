import Link from "next/link";
import type { OrgNode } from "@/lib/memory";

/** People arranged by who they report to. Managers are set on each person's page. */
export function OrgChart({ roots }: { roots: OrgNode[] }) {
  if (!roots.length) return <p className="text-muted-foreground py-10 text-center text-sm">No people yet.</p>;
  const managers = roots.filter((r) => r.reports.length);
  const unplaced = roots.filter((r) => !r.reports.length);
  return (
    <div className="space-y-6" data-testid="org-chart">
      <ul className="space-y-1">
        {managers.map((n) => (
          <Node key={n.id} n={n} />
        ))}
      </ul>
      {unplaced.length > 0 && (
        <div className="space-y-2">
          <p className="text-muted-foreground text-xs font-medium">No manager set yet. Open a person to add one.</p>
          <ul className="flex flex-wrap gap-2">
            {unplaced.map((n) => (
              <li key={n.id}>
                <Link href={`/hub/memory/${n.id}`} className="bg-card hover:bg-accent/60 inline-flex flex-col rounded-lg border px-3 py-1.5 text-sm">
                  <span className="font-medium">{n.title}</span>
                  {n.role && <span className="text-muted-foreground text-xs">{n.role}</span>}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function Node({ n }: { n: OrgNode }) {
  return (
    <li>
      <Link href={`/hub/memory/${n.id}`} className="bg-card hover:bg-accent/60 inline-flex items-baseline gap-2 rounded-lg border px-3 py-1.5 text-sm" data-person={n.title}>
        <span className="font-medium">{n.title}</span>
        {n.role && <span className="text-muted-foreground text-xs">{n.role}</span>}
        {n.reports.length > 0 && <span className="text-muted-foreground text-xs tabular-nums">· {n.reports.length}</span>}
      </Link>
      {n.reports.length > 0 && (
        <ul className="border-border mt-1 ml-4 space-y-1 border-l pl-4">
          {n.reports.map((r) => (
            <Node key={r.id} n={r} />
          ))}
        </ul>
      )}
    </li>
  );
}
