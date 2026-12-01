import Link from "next/link";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { Boxes, Search } from "lucide-react";
import { requireUser } from "@/lib/session";
import { env } from "@/lib/env";
import { listApiTokens, locationCounts, queryEntries, recentEvents, teamOf } from "@/lib/repo";
import { listFactories } from "@/lib/factories";
import { connectorSummaries } from "@/lib/connectors/summary";
import { ConnectorCard } from "@/components/connector-card";
import { SharingForm } from "@/components/sharing-form";
import { ReturnToast } from "@/components/return-toast";
import { UserMenu } from "@/components/user-menu";
import { LiveProvider } from "@/components/hub/live";
import { PresenceStack } from "@/components/hub/presence";
import { ActivityFeed } from "@/components/hub/activity-feed";
import { EntryList } from "@/components/hub/entry-list";
import { LocationTree } from "@/components/hub/location-tree";
import { AgentsPanel } from "@/components/hub/agents-panel";
import { FactoriesPanel } from "@/components/hub/factories-panel";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

const TABS = [
  { id: "context", label: "Context" },
  { id: "factories", label: "Factories" },
  { id: "tools", label: "Tools" },
  { id: "agents", label: "Agents" },
] as const;

export default async function HubPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; prefix?: string; q?: string }>;
}) {
  const user = await requireUser();
  if (!user.onboarded_at) redirect("/onboarding/tools");
  const { tab = "context", prefix, q } = await searchParams;
  const team = teamOf(user);

  return (
    <LiveProvider initialEvents={recentEvents(user)}>
      <Suspense>
        <ReturnToast />
      </Suspense>
      <div className="bg-muted/40 min-h-svh">
        <header className="bg-background sticky top-0 z-10 border-b">
          <div className="mx-auto flex h-14 max-w-7xl items-center gap-6 px-4">
            <Link href="/hub" className="flex items-center gap-2 font-semibold">
              <div className="bg-primary text-primary-foreground flex size-7 items-center justify-center rounded-md">
                <Boxes className="size-4" />
              </div>
              <span className="hidden sm:inline">Workplace Hub</span>
            </Link>
            <nav className="flex items-center gap-1">
              {TABS.map((t) => (
                <Link
                  key={t.id}
                  href={`/hub?tab=${t.id}`}
                  aria-current={tab === t.id ? "page" : undefined}
                  className={cn(
                    "rounded-md px-3 py-1.5 text-sm",
                    tab === t.id ? "bg-accent font-medium" : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {t.label}
                </Link>
              ))}
            </nav>
            <div className="ml-auto flex items-center gap-4">
              <PresenceStack />
              <UserMenu user={user} />
            </div>
          </div>
        </header>

        <main className="mx-auto max-w-7xl px-4 py-6">
          {tab === "context" && <ContextTab userId={user.id} prefix={prefix} q={q} />}
          {tab === "factories" && <FactoriesPanel factories={listFactories(user)} viewerId={user.id} />}
          {tab === "tools" && <ToolsTab userId={user.id} handle={user.handle} team={team} />}
          {tab === "agents" && <AgentsPanel tokens={listApiTokens(user.id)} baseUrl={env.appUrl} handle={user.handle} team={team} />}
        </main>
      </div>
    </LiveProvider>
  );
}

async function ContextTab({ userId, prefix, q }: { userId: string; prefix?: string; q?: string }) {
  const user = await requireUser();
  const entries = queryEntries(user, { prefix, q, limit: 100 });
  return (
    <div className="grid gap-6 lg:grid-cols-[240px_minmax(0,1fr)_320px]">
      <aside className="space-y-2">
        <h2 className="text-muted-foreground px-2 text-xs font-medium uppercase tracking-wide">Locations</h2>
        <LocationTree locations={locationCounts(user)} active={prefix} />
      </aside>
      <Card className="gap-4">
        <CardHeader className="gap-3">
          <CardTitle className="flex items-center gap-2">
            {prefix ? <code className="text-base">{prefix}</code> : "All context"}
            <Badge variant="secondary">{entries.length}</Badge>
          </CardTitle>
          <form className="relative" action="/hub">
            {prefix && <input type="hidden" name="prefix" value={prefix} />}
            <Search className="text-muted-foreground absolute top-2.5 left-2.5 size-4" />
            <Input name="q" defaultValue={q} placeholder="Search titles and content" className="pl-8" />
          </form>
        </CardHeader>
        <CardContent>
          <EntryList entries={entries} viewerId={userId} />
        </CardContent>
      </Card>
      <aside>
        <ActivityFeed />
      </aside>
    </div>
  );
}

function ToolsTab({ userId, handle, team }: { userId: string; handle: string; team: string }) {
  const all = connectorSummaries(userId);
  const connected = all.filter((c) => c.connection);
  return (
    <div className="space-y-8">
      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Connected tools</h2>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {all.map((c) => (
            <ConnectorCard key={c.id} c={c} returnTo="/hub?tab=tools" />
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
