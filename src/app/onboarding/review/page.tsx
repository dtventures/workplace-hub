import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, ArrowRight, Building2, FolderTree, Lock, Sparkles, Users } from "lucide-react";
import { requireUser } from "@/lib/session";
import { finishOnboarding } from "@/app/actions";
import { locationCounts, teamOf } from "@/lib/repo";
import { connectorSummaries } from "@/lib/connectors/summary";
import { templateFor } from "@/lib/team-templates";
import { ConnectorLogo } from "@/components/connector-logo";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export default async function ReviewStep() {
  const user = await requireUser();
  const connected = connectorSummaries(user.id).filter((c) => c.connection);
  if (!connected.length) redirect("/onboarding/tools");
  const team = teamOf(user);
  const template = templateFor(user.team);
  const mine = locationCounts(user).filter(
    (l) => l.location.startsWith(`people/${user.handle}/`) || l.location.startsWith(`teams/${team}/`) || l.location.startsWith("org/")
  );
  const total = connected.reduce((n, c) => n + c.entryCount, 0);
  const icon = (loc: string) =>
    loc.startsWith("people/") ? <Lock className="size-3.5" /> : loc.startsWith("teams/") ? <Users className="size-3.5" /> : <Building2 className="size-3.5" />;

  return (
    <div className="space-y-8">
      <div className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">You&apos;re plugged in</h1>
        <p className="text-muted-foreground">
          {total} pieces of context from {connected.length} tool{connected.length === 1 ? "" : "s"} are now in the hub, where
          your agents and your team&apos;s agents can read and build on them.
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Connected</CardTitle>
            <CardDescription>Synced just now</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {connected.map((c) => (
              <div key={c.id} className="flex items-center gap-3 text-sm">
                <ConnectorLogo id={c.id} brand={c.brand} className="size-7 text-[10px]" />
                <div className="min-w-0 flex-1">
                  <div className="font-medium">{c.name}</div>
                  <div className="text-muted-foreground truncate text-xs">{c.connection?.account_label}</div>
                </div>
                <Badge variant="secondary">{c.entryCount} items</Badge>
              </div>
            ))}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <FolderTree className="size-4" /> Where it landed
            </CardTitle>
            <CardDescription>Locations in the shared context store</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {mine.map((l) => (
              <div key={l.location} className="flex items-center gap-2 text-sm">
                <span className="text-muted-foreground">{icon(l.location)}</span>
                <code className="flex-1 truncate text-xs">{l.location}</code>
                <span className="text-muted-foreground text-xs">{l.count}</span>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Set up for {template.label}</CardTitle>
          <CardDescription>When you enter, your hub starts with your team&apos;s skills and these workflows. You can pause any of them.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2">
            <div className="text-muted-foreground text-xs font-medium">Skills</div>
            {template.skills.length === 0 && <p className="text-muted-foreground text-sm">None in this template yet.</p>}
            {template.skills.map((s) => (
              <div key={s.name} className="text-sm">
                <span className="font-medium">{s.name}</span>
                <span className="text-muted-foreground"> · {s.description}</span>
              </div>
            ))}
          </div>
          <div className="space-y-2">
            <div className="text-muted-foreground text-xs font-medium">Workflows</div>
            {template.workflows.length === 0 && <p className="text-muted-foreground text-sm">None in this template yet.</p>}
            {template.workflows.map((w) => (
              <div key={w.key} className="text-sm">
                <span className="font-medium">{w.name}</span>
                <span className="text-muted-foreground"> · {w.description}</span>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      <Card className="bg-primary text-primary-foreground">
        <CardContent className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="flex items-start gap-3">
            <Sparkles className="mt-0.5 size-5 shrink-0" />
            <div>
              <div className="font-medium">Next: point your agents at the hub</div>
              <div className="text-primary-foreground/70 text-sm">
                From the hub you can create an agent token, browse context, and see which teammates are online.
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="step-actions">
        <Button variant="ghost" asChild>
          <Link href="/onboarding/sharing">
            <ArrowLeft /> Back
          </Link>
        </Button>
        <form action={finishOnboarding}>
          <Button type="submit" data-testid="enter-hub">
            Enter the hub <ArrowRight />
          </Button>
        </form>
      </div>
    </div>
  );
}
