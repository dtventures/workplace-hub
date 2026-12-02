import Link from "next/link";
import { redirect } from "next/navigation";
import { Bot, Search, ShieldCheck, Sparkles, X } from "lucide-react";
import { suggestWorkflows } from "@/lib/suggestions";
import { listDocUpdates } from "@/lib/freshness";
import { pendingReviews } from "@/lib/skills";
import { requireUser } from "@/lib/session";
import { env } from "@/lib/env";
import { isAdmin, listApiTokens, queryEntries, teamOf, type User } from "@/lib/repo";
import { allGroups, CREATABLE, listObjects, listSpaces, objectCounts, orgChart, searchMemory, spaceMembers, type MemoryObject } from "@/lib/memory";
import { listCollections } from "@/lib/collections";
import { listFields } from "@/lib/fields";
import { COLLECTION_TEMPLATES, OBJECT_TYPES, TYPES, typeBySlug, type ObjectType } from "@/lib/ontology";
import { NewRecord } from "@/components/hub/memory/record-forms";
import { DatabaseLink, NewDatabase } from "@/components/hub/memory/database-forms";
import { AddPrivateField, MemberToggle, NewTeamspace } from "@/components/hub/memory/space-admin";
import { OrgChart } from "@/components/hub/memory/org-chart";
import { TypeIcon } from "@/components/hub/memory/type-icon";
import { Lock } from "lucide-react";
import { db } from "@/lib/db";
import { MemoryNav } from "@/components/hub/memory/memory-nav";
import { MemoryOverview } from "@/components/hub/memory/overview";
import { TaskBoard } from "@/components/hub/memory/task-board";
import { ObjectTable } from "@/components/hub/memory/object-table";
import { SearchResults } from "@/components/hub/memory/search-results";
import { listSkills } from "@/lib/skills";
import { describeTools } from "@/lib/toolbox";
import { connectors } from "@/lib/connectors/registry";
import { applyFilters, areaLabel, facetCounts, SCOPES, type Filters, type Scope } from "@/lib/facets";
import { ConnectorLogo } from "@/components/connector-logo";
import { ActivityFeed } from "@/components/hub/activity-feed";
import { EntryList } from "@/components/hub/entry-list";
import { AgentsPanel } from "@/components/hub/agents-panel";
import { BotPanel } from "@/components/hub/bot-panel";
import { slackBotConfigured } from "@/lib/bot";
import { SkillsPanel } from "@/components/hub/skills-panel";
import { WorkflowsPanel } from "@/components/hub/workflows-panel";
import { DrivePanel } from "@/components/hub/drive-panel";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

type SP = { view?: string; mine?: string; tab?: string; db?: string; iq?: string; scope?: string; area?: string; source?: string; q?: string; files?: string; space?: string };

export default async function HubPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const tab = sp.tab === "context" ? "memory" : (sp.tab ?? "memory");
  if (tab === "apps") redirect("/hub/settings");
  const team = teamOf(user);
  return (
    <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 sm:py-10">
      {tab === "memory" && <MemoryTab user={user} sp={sp} />}
      {tab === "skills" && <SkillsPanel skills={listSkills(user)} viewerId={user.id} />}
      {tab === "workflows" && <WorkflowsPanel user={user} />}
      {tab === "drive" && <DrivePanel user={user} filter={sp.files} view={sp.view === "grid" ? "grid" : "list"} />}
      {tab === "bot" && <BotPanel baseUrl={env.appUrl} name={user.name} slackReady={slackBotConfigured()} />}
      {tab === "agents" && <AgentsPanel tokens={listApiTokens(user.id)} tools={describeTools().map(({ name, title, description, ready, note }) => ({ name, title, description, ready, note }))} baseUrl={env.appUrl} handle={user.handle} team={team} />}
    </main>
  );
}

const brands = new Map(connectors.map((c) => [c.id, c]));

async function MemoryTab({ user, sp }: { user: User; sp: SP }) {
  const counts = objectCounts(user);
  const items = queryEntries(user, { limit: 200 }).length;
  const def = sp.db ? typeBySlug(sp.db) : undefined;
  const spaces = listSpaces(user);
  const space = sp.space ? spaces.find((x) => x.id === sp.space) : undefined;
  const spaceOptions = spaces.map(({ id, name }) => ({ id, name }));
  const active = sp.q ? "search" : space ? `space:${space.id}` : sp.db === "items" ? "items" : def ? def.slug : "overview";
  const suggestions = suggestWorkflows(user).length;
  const docUpdates = listDocUpdates(user, { mine: true });
  const reviews = pendingReviews(user);
  let body: React.ReactNode;
  let actions: React.ReactNode = null;
  if (sp.q) body = <SearchResults q={sp.q} hits={await searchMemory(user, sp.q, { limit: 30 })} />;
  else if (space) body = <SpaceView user={user} space={space} spaces={spaceOptions} />;
  else if (sp.db === "items") body = <ItemsView user={user} sp={sp} />;
  else if (def?.type === "task") {
    const all = listObjects(user, { type: "task", limit: 300 });
    const tasks = sp.mine ? all.filter((t) => t.props.assignee === user.name) : all;
    const qs = (o: Partial<SP>) => "/hub?" + new URLSearchParams({ db: "tasks", ...(sp.view ? { view: sp.view } : {}), ...(sp.mine ? { mine: "1" } : {}), ...o } as Record<string, string>).toString().replace(/&?(view|mine)=(?=&|$)/g, "");
    body = (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2" data-testid="task-views">
          <div className="bg-muted inline-flex rounded-lg p-[3px]">
            {[["board", "Board"], ["table", "Table"]].map(([v, l]) => (
              <Link key={v} href={qs({ view: v === "board" ? "" : v })} className={`rounded-md px-3 py-1 text-sm font-medium ${(sp.view ?? "board") === v ? "bg-card shadow-xs" : "text-muted-foreground"}`}>
                {l}
              </Link>
            ))}
          </div>
          <Link href={qs({ mine: sp.mine ? "" : "1" })} className={`rounded-full border px-3 py-1 text-xs font-medium ${sp.mine ? "bg-primary text-primary-foreground border-primary" : "bg-card"}`} aria-pressed={Boolean(sp.mine)}>
            Assigned to me
          </Link>
          <span className="text-muted-foreground ml-auto text-xs">{tasks.length} tasks from Linear, Jira, GitHub and your agents</span>
        </div>
        {sp.view === "table" ? <Card><CardContent><ObjectTable type="task" objects={tasks} /></CardContent></Card> : <TaskBoard tasks={tasks} me={user.name} />}
      </div>
    );
  }
  else if (def?.type === "person" && sp.view === "org") body = <OrgChart roots={orgChart(user)} />;
  else if (def) body = <ObjectTable type={def.type} objects={listObjects(user, { type: def.type, limit: 300 })} />;
  else {
    const recent = Object.fromEntries(OBJECT_TYPES.map((t) => [t, listObjects(user, { type: t, limit: 3 })])) as Record<ObjectType, MemoryObject[]>;
    body = <MemoryOverview counts={counts} recent={recent} />;
  }
  if (def && !sp.q && !space) {
    const groupName = new Map(allGroups().map((g) => [g.id, g.name]));
    const fields = listFields(def.type);
    actions = (
      <div className="flex flex-wrap items-center gap-2">
        {def.type === "person" && (
          <div className="bg-muted inline-flex rounded-lg p-[3px]" data-testid="people-views">
            {[["", "Table"], ["org", "Org chart"]].map(([v, l]) => (
              <Link key={v} href={`/hub?db=people${v ? `&view=${v}` : ""}`} className={`rounded-md px-3 py-1 text-sm font-medium ${(sp.view ?? "") === v ? "bg-card shadow-xs" : "text-muted-foreground"}`}>
                {l}
              </Link>
            ))}
          </div>
        )}
        {fields.map((f) => (
          <span key={f.key} className="text-muted-foreground inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs" data-field-def={f.key}>
            {f.readers.length > 0 && <Lock className="size-3" />} {f.label}
            {f.readers.length > 0 && <span>· only {f.readers.map((r) => groupName.get(r) ?? r).join(", ")}</span>}
          </span>
        ))}
        {isAdmin(user) && <AddPrivateField type={def.type} groups={allGroups()} />}
        {CREATABLE.includes(def.type) && <NewRecord type={def.type} singular={def.singular} spaces={spaceOptions} />}
      </div>
    );
  }
  const heading = sp.q ? `Results for “${sp.q}”` : space ? space.name : sp.db === "items" ? "Everything synced" : def ? def.label : "Memory";
  const sub = sp.q
    ? "Projects, tasks, documents, meetings, plans, people, teams and customers first, then the raw items they came from."
    : space
      ? space.description
    : sp.db === "items"
      ? "Every item your apps and agents added, before it was organized."
      : def
        ? def.description
        : "Everything your apps and agents add is organized into a few core databases, so people and agents can find it fast.";
  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-[220px_minmax(0,1fr)] lg:gap-10">
      <aside className="lg:sticky lg:top-20 lg:self-start">
        <MemoryNav active={active} counts={counts} items={items} spaces={spaces} admin={isAdmin(user) ? <NewTeamspace /> : undefined} />
      </aside>
      <div className="min-w-0 space-y-5">
        <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
          <div className="space-y-1">
            <h1 className="text-xl font-semibold tracking-tight">{heading}</h1>
            <p className="text-muted-foreground max-w-2xl text-sm">{sub}</p>
          </div>
          <form action="/hub" className="relative md:w-80" role="search">
            <Search className="text-muted-foreground absolute top-2.5 left-2.5 size-4" />
            <Input name="q" defaultValue={sp.q} placeholder="Search memory" aria-label="Search memory" className="bg-card pl-8" />
          </form>
        </div>
        {actions}
        {!sp.q && !sp.db && !space && docUpdates.length + reviews.length > 0 && (
          <Card className="gap-3 border-amber-300 py-4 dark:border-amber-700" data-testid="needs-review">
            <CardContent className="space-y-2 px-4">
              <div className="flex items-center gap-2 text-sm font-medium">
                <ShieldCheck className="size-4" /> Needs your review
              </div>
              {docUpdates.map((u) => (
                <Link key={u.id} href={u.object_id ? `/hub/memory/${u.object_id}` : "/hub?db=documents"} className="hover:bg-accent/60 -mx-2 block rounded-md px-2 py-1.5 text-sm">
                  <span className="font-medium">{u.doc_title}</span> may be out of date
                  <span className="text-muted-foreground block truncate text-xs">{u.reason}</span>
                </Link>
              ))}
              {reviews.map((r) => (
                <Link key={r.id} href={`/hub/skills/${r.skill_slug}`} className="hover:bg-accent/60 -mx-2 block rounded-md px-2 py-1.5 text-sm">
                  <span className="font-medium">{r.skill_name}</span> result for {r.requester_name} is waiting for you
                  <span className="text-muted-foreground block truncate text-xs">{r.input}</span>
                </Link>
              ))}
            </CardContent>
          </Card>
        )}
        {!sp.q && !sp.db && !space && suggestions > 0 && (
          <Link href="/hub?tab=workflows" className="bg-card hover:bg-accent/50 flex items-center gap-3 rounded-xl border p-4 text-sm transition-colors" data-testid="suggestion-banner">
            <Sparkles className="size-4 shrink-0" />
            <span className="flex-1">
              <span className="font-medium">{suggestions} workflow{suggestions === 1 ? "" : "s"} suggested for you</span>
              <span className="text-muted-foreground block text-xs">Based on your team, your calendar and how you work</span>
            </span>
          </Link>
        )}
        {(def && def.type !== "task" && !space) || sp.q ? <Card><CardContent>{body}</CardContent></Card> : body}
        {!sp.q && !sp.db && !space && <ActivityFeed />}
      </div>
    </div>
  );
}


function ItemsView({ user, sp }: { user: User; sp: SP }) {
  const filters: Filters = {
    scope: (["all", "private", "team", "org"].includes(sp.scope ?? "") ? sp.scope : "all") as Scope,
    area: sp.area || undefined,
    source: sp.source || undefined,
    q: sp.iq || undefined,
  };
  const all = queryEntries(user, { limit: 200 });
  const shown = applyFilters(all, filters);
  const counts = facetCounts(all, filters);

  const href = (patch: Partial<Filters>) => {
    const next = { ...filters, ...patch };
    const qs = new URLSearchParams({ db: "items" });
    if (next.scope && next.scope !== "all") qs.set("scope", next.scope);
    if (next.area) qs.set("area", next.area);
    if (next.source) qs.set("source", next.source);
    if (next.q) qs.set("iq", next.q);
    return `/hub?${qs.toString()}`;
  };

  const areas = Object.entries(counts.area).sort((a, b) => b[1] - a[1]);
  const sources = Object.entries(counts.source).sort((a, b) => b[1] - a[1]);
  const anyFilter = filters.area || filters.source || filters.q || filters.scope !== "all";

  return (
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
                    filters.scope === s.id ? "bg-card shadow-sm" : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {s.label} <span className="text-muted-foreground text-xs">{(counts.scope as Record<string, number>)[s.id] ?? 0}</span>
                </Link>
              ))}
            </div>
            <form className="relative sm:w-64" action="/hub">
              <input type="hidden" name="db" value="items" />
              {filters.scope !== "all" && <input type="hidden" name="scope" value={filters.scope} />}
              {filters.area && <input type="hidden" name="area" value={filters.area} />}
              {filters.source && <input type="hidden" name="source" value={filters.source} />}
              <Search className="text-muted-foreground absolute top-2.5 left-2.5 size-4" />
              <Input name="iq" defaultValue={filters.q} placeholder="Filter items" className="pl-8" />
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
                    <ConnectorLogo id={s} brand={c.brand} className="size-4 rounded-[4px] border-0 text-[7px] shadow-none [&_svg]:size-full" />
                  ) : (
                    <Bot className="size-3.5" />
                  )}
                  {c?.name ?? "Agents & people"} <span className="text-muted-foreground">{n}</span>
                </Chip>
              );
            })}
            {anyFilter && (
              <Link href="/hub?db=items" className="text-muted-foreground hover:text-foreground ml-auto flex items-center gap-1 text-xs">
                <X className="size-3" /> Clear
              </Link>
            )}
          </div>
        </CardHeader>
        <CardContent>
          <EntryList entries={shown} viewerId={user.id} />
        </CardContent>
      </Card>
  );
}

function Chip({ href, active, children }: { href: string; active: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      aria-pressed={active}
      className={cn(
        "inline-flex h-7 items-center gap-1.5 rounded-full border px-3 text-xs font-medium whitespace-nowrap transition-colors",
        active ? "bg-primary text-primary-foreground border-primary [&_span]:text-primary-foreground/70" : "bg-card hover:bg-accent"
      )}
    >
      {children}
    </Link>
  );
}

/**
 * A teamspace: the records filed in it (and synced items shared with the same people), its
 * databases, and who's in it. Membership is access, so adding someone shares all of this.
 */
function SpaceView({ user, space, spaces }: { user: User; space: { id: string; name: string; kind: string }; spaces: { id: string; name: string }[] }) {
  const objects = listObjects(user, { space: space.id, limit: 300 }).filter((o) => o.type !== "person" && o.type !== "team");
  const byType = OBJECT_TYPES.map((t) => [t, objects.filter((o) => o.type === t)] as const).filter(([, xs]) => xs.length);
  const dbs = listCollections(user, { space: space.id });
  const members = spaceMembers(space.id);
  const everyone = space.kind === "team" && isAdmin(user) ? (db.prepare("SELECT id, name, team FROM users ORDER BY name").all() as { id: string; name: string; team: string | null }[]) : [];
  const ids = new Set(members.map((m) => m.id));
  return (
    <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_18rem]" data-testid="space-view">
      <div className="min-w-0 space-y-5">
        <div className="flex flex-wrap gap-2">
          {CREATABLE.filter((t) => t !== "customer").map((t) => (
            <NewRecord key={t} type={t} singular={TYPES[t].singular} spaces={spaces} defaultSpace={space.id} />
          ))}
        </div>
        {byType.length === 0 && (
          <Card>
            <CardContent className="text-muted-foreground py-10 text-center text-sm">Nothing filed here yet. Create a project, plan or meeting, or share an app&apos;s items with this group.</CardContent>
          </Card>
        )}
        {byType.map(([t, xs]) => (
          <Card key={t} className="gap-3">
            <CardHeader>
              <h2 className="flex items-center gap-2 font-medium">
                <TypeIcon type={t} className="text-foreground" /> {TYPES[t].label}
                <span className="text-muted-foreground text-sm font-normal tabular-nums">{xs.length}</span>
              </h2>
            </CardHeader>
            <CardContent>
              <ObjectTable type={t} objects={xs.slice(0, 20)} />
            </CardContent>
          </Card>
        ))}
      </div>
      <div className="space-y-5">
        <Card className="gap-3">
          <CardHeader>
            <h2 className="font-medium">Databases</h2>
          </CardHeader>
          <CardContent className="space-y-3">
            {dbs.map((d) => (
              <DatabaseLink key={d.id} id={d.id} title={d.title} rows={d.row_count ?? 0} template={d.template} />
            ))}
            <NewDatabase space={space.id} templates={Object.entries(COLLECTION_TEMPLATES).map(([id, t]) => ({ id, label: t.label, description: t.description }))} />
          </CardContent>
        </Card>
        {space.kind === "team" && (
          <Card className="gap-3" data-testid="space-members">
            <CardHeader>
              <h2 className="font-medium">Members</h2>
              <p className="text-muted-foreground text-xs">Everyone here sees what&apos;s shared with {space.name}. People join or leave, and access follows.</p>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              {(everyone.length ? everyone : members).map((m) => (
                <div key={m.id} className="flex items-center gap-2">
                  <span className="flex-1 truncate">{m.name}</span>
                  {members.find((x) => x.id === m.id)?.home && <span className="text-muted-foreground text-xs">home team</span>}
                  {everyone.length > 0 && <MemberToggle space={space.id} userId={m.id} name={m.name} member={ids.has(m.id)} locked={members.find((x) => x.id === m.id)?.home} />}
                </div>
              ))}
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
