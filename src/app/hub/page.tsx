import Link from "next/link";
import { Bot, Search, Sparkles, X } from "lucide-react";
import { suggestWorkflows } from "@/lib/suggestions";
import { requireUser } from "@/lib/session";
import { env } from "@/lib/env";
import { listApiTokens, queryEntries, teamOf, type User } from "@/lib/repo";
import { listSkills } from "@/lib/skills";
import { describeTools } from "@/lib/toolbox";
import { connectors } from "@/lib/connectors/registry";
import { connectorSummaries } from "@/lib/connectors/summary";
import { applyFilters, areaLabel, facetCounts, SCOPES, type Filters, type Scope } from "@/lib/facets";
import { ConnectorCard } from "@/components/connector-card";
import { ConnectorLogo } from "@/components/connector-logo";
import { SharingForm } from "@/components/sharing-form";
import { ActivityFeed } from "@/components/hub/activity-feed";
import { EntryList } from "@/components/hub/entry-list";
import { AgentsPanel } from "@/components/hub/agents-panel";
import { SkillsPanel } from "@/components/hub/skills-panel";
import { WorkflowsPanel } from "@/components/hub/workflows-panel";
import { DrivePanel } from "@/components/hub/drive-panel";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

type SP = { tab?: string; scope?: string; area?: string; source?: string; q?: string; files?: string };

export default async function HubPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const tab = sp.tab ?? "context";
  const team = teamOf(user);
  return (
    <main className="mx-auto max-w-7xl px-4 py-6">
      {tab === "context" && <ContextTab user={user} sp={sp} />}
      {tab === "skills" && <SkillsPanel skills={listSkills(user)} viewerId={user.id} />}
      {tab === "workflows" && <WorkflowsPanel user={user} />}
      {tab === "drive" && <DrivePanel user={user} filter={sp.files} />}
      {tab === "apps" && <ToolsTab userId={user.id} handle={user.handle} team={team} />}
      {tab === "agents" && <AgentsPanel tokens={listApiTokens(user.id)} tools={describeTools().map(({ name, title, description, ready, note }) => ({ name, title, description, ready, note }))} baseUrl={env.appUrl} handle={user.handle} team={team} />}
    </main>
  );
}

const brands = new Map(connectors.map((c) => [c.id, c]));

function ContextTab({ user, sp }: { user: User; sp: SP }) {
  const filters: Filters = {
    scope: (["all", "private", "team", "org"].includes(sp.scope ?? "") ? sp.scope : "all") as Scope,
    area: sp.area || undefined,
    source: sp.source || undefined,
    q: sp.q || undefined,
  };
  const all = queryEntries(user, { limit: 200 });
  const shown = applyFilters(all, filters);
  const counts = facetCounts(all, filters);
  const suggestions = suggestWorkflows(user).length;

  const href = (patch: Partial<Filters>) => {
    const next = { ...filters, ...patch };
    const qs = new URLSearchParams();
    if (next.scope && next.scope !== "all") qs.set("scope", next.scope);
    if (next.area) qs.set("area", next.area);
    if (next.source) qs.set("source", next.source);
    if (next.q) qs.set("q", next.q);
    const s = qs.toString();
    return s ? `/hub?${s}` : "/hub";
  };

  const areas = Object.entries(counts.area).sort((a, b) => b[1] - a[1]);
  const sources = Object.entries(counts.source).sort((a, b) => b[1] - a[1]);
  const anyFilter = filters.area || filters.source || filters.q || filters.scope !== "all";

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      <Card className="gap-4">
        <CardHeader className="gap-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="bg-muted inline-flex w-fit rounded-lg p-[3px]" role="tablist" aria-label="Who it's shared with">
              {SCOPES.map((s) => (
                <Link
                  key={s.id}
                  href={href({ scope: s.id })}
                  role="tab"
                  aria-selected={filters.scope === s.id}
                  className={cn(
                    "rounded-md px-3 py-1 text-sm font-medium whitespace-nowrap",
                    filters.scope === s.id ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {s.label} <span className="text-muted-foreground text-xs">{(counts.scope as Record<string, number>)[s.id] ?? 0}</span>
                </Link>
              ))}
            </div>
            <form className="relative sm:w-64" action="/hub">
              {filters.scope !== "all" && <input type="hidden" name="scope" value={filters.scope} />}
              {filters.area && <input type="hidden" name="area" value={filters.area} />}
              {filters.source && <input type="hidden" name="source" value={filters.source} />}
              <Search className="text-muted-foreground absolute top-2.5 left-2.5 size-4" />
              <Input name="q" defaultValue={filters.q} placeholder="Search context" className="pl-8" />
            </form>
          </div>

          <div className="flex flex-wrap items-center gap-2" aria-label="Filter by area">
            {areas.map(([a, n]) => (
              <Chip key={a} href={href({ area: filters.area === a ? undefined : a })} active={filters.area === a}>
                {areaLabel(a)} <span className="text-muted-foreground">{n}</span>
              </Chip>
            ))}
            <span className="bg-border mx-1 hidden h-5 w-px sm:block" />
            {sources.map(([s, n]) => {
              const c = brands.get(s);
              return (
                <Chip key={s} href={href({ source: filters.source === s ? undefined : s })} active={filters.source === s}>
                  {c ? (
                    <ConnectorLogo brand={c.brand} className="size-4 rounded-[4px] text-[7px]" />
                  ) : (
                    <Bot className="size-3.5" />
                  )}
                  {c?.name ?? "Agents & people"} <span className="text-muted-foreground">{n}</span>
                </Chip>
              );
            })}
            {anyFilter && (
              <Link href="/hub" className="text-muted-foreground hover:text-foreground ml-auto flex items-center gap-1 text-xs">
                <X className="size-3" /> Clear
              </Link>
            )}
          </div>
        </CardHeader>
        <CardContent>
          <EntryList entries={shown} viewerId={user.id} />
        </CardContent>
      </Card>
      <aside className="space-y-4">
        {suggestions > 0 && (
          <Link href="/hub?tab=workflows" className="bg-card hover:bg-accent/50 flex items-center gap-3 rounded-xl border p-4 text-sm transition-colors" data-testid="suggestion-banner">
            <Sparkles className="size-4 shrink-0" />
            <span className="flex-1">
              <span className="font-medium">{suggestions} workflow{suggestions === 1 ? "" : "s"} suggested for you</span>
              <span className="text-muted-foreground block text-xs">Based on your team, your calendar and how you work</span>
            </span>
          </Link>
        )}
        <ActivityFeed />
      </aside>
    </div>
  );
}

function Chip({ href, active, children }: { href: string; active: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      aria-pressed={active}
      className={cn(
        "inline-flex h-7 items-center gap-1.5 rounded-full border px-3 text-xs font-medium whitespace-nowrap transition-colors",
        active ? "bg-primary text-primary-foreground border-primary [&_span]:text-primary-foreground/70" : "bg-background hover:bg-accent"
      )}
    >
      {children}
    </Link>
  );
}

function ToolsTab({ userId, handle, team }: { userId: string; handle: string; team: string }) {
  const all = connectorSummaries(userId);
  const connected = all.filter((c) => c.connection);
  return (
    <div className="space-y-8">
      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Connected apps</h2>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {all.map((c) => (
            <ConnectorCard key={c.id} c={c} returnTo="/hub?tab=apps" />
          ))}
        </div>
      </section>
      {connected.length > 0 && (
        <section className="max-w-3xl space-y-3">
          <h2 className="text-lg font-semibold">Sharing</h2>
          <SharingForm connectors={connected} handle={handle} team={team} mode="hub" />
        </section>
      )}
    </div>
  );
}
