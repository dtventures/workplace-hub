import { Bot, Calendar, CircleDot, FileText, GitPullRequest, Hash, MessageSquare, FolderGit2, File, Brain } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { Entry } from "@/lib/repo";
import { connectors } from "@/lib/connectors/registry";
import { ConnectorLogo } from "@/components/connector-logo";
import { RelativeTime } from "./relative-time";

const KIND_ICON: Record<string, React.ElementType> = {
  message: MessageSquare,
  channel: Hash,
  document: FileText,
  event: Calendar,
  repo: FolderGit2,
  issue: CircleDot,
  pull_request: GitPullRequest,
  file: File,
  memory: Brain,
  task: CircleDot,
};

const brands = new Map(connectors.map((c) => [c.id, c.brand]));

export function EntryList({ entries, viewerId }: { entries: Entry[]; viewerId: string }) {
  if (!entries.length)
    return <p className="text-muted-foreground py-10 text-center text-sm">No context here yet.</p>;
  return (
    <ul className="divide-y" data-testid="entries">
      {entries.map((e) => {
        const Icon = KIND_ICON[e.kind] ?? FileText;
        const brand = e.connector_id ? brands.get(e.connector_id) : undefined;
        return (
          <li key={e.id} className="flex gap-3 py-3">
            {brand ? (
              <ConnectorLogo id={e.connector_id ?? undefined} brand={brand} className="size-8 text-[10px]" />
            ) : (
              <div className="bg-muted flex size-8 shrink-0 items-center justify-center rounded-lg">
                <Bot className="size-4" />
              </div>
            )}
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-center gap-2">
                <Icon className="text-muted-foreground size-3.5 shrink-0" />
                {e.url ? (
                  <a href={e.url} target="_blank" rel="noreferrer" className="truncate text-sm font-medium hover:underline">
                    {e.title}
                  </a>
                ) : (
                  <span className="truncate text-sm font-medium">{e.title}</span>
                )}
              </div>
              {e.body && <p className="text-muted-foreground line-clamp-2 text-sm">{e.body}</p>}
              <div className="text-muted-foreground flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                <code>{e.location}</code>
                <span>·</span>
                <RelativeTime iso={e.occurred_at} />
                {e.author && (
                  <>
                    <span>·</span>
                    <span>{e.author}</span>
                  </>
                )}
                {e.owner_id !== viewerId && (
                  <Badge variant="outline" className="text-[10px]">
                    via {e.owner_name}
                  </Badge>
                )}
                {e.source === "agent" && (
                  <Badge variant="secondary" className="text-[10px]">
                    agent
                  </Badge>
                )}
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
