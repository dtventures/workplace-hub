import Link from "next/link";
import { Suspense } from "react";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { requireUser } from "@/lib/session";
import { connectorSummaries } from "@/lib/connectors/summary";
import { recommendedTools } from "@/lib/team-setup";
import { templateFor } from "@/lib/team-templates";
import { ConnectorCard } from "@/components/connector-card";
import { ReturnToast } from "@/components/return-toast";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";

export default async function ToolsStep() {
  const user = await requireUser();
  const all = connectorSummaries(user.id);
  const connected = all.filter((c) => c.connection).length;
  const template = templateFor(user.team);
  const recs = new Map(recommendedTools(user).map((r) => [r.connectorId, r]));
  const hint = (id: string) => {
    const r = recs.get(id);
    if (!r) return undefined;
    return r.teammates ? `${r.teammates} teammate${r.teammates === 1 ? " uses" : "s use"} this` : `Recommended for ${template.label}`;
  };
  const recommended = all.filter((c) => recs.has(c.id)).sort((a, b) => [...recs.keys()].indexOf(a.id) - [...recs.keys()].indexOf(b.id));
  const others = all.filter((c) => !recs.has(c.id));
  const nextUnconnected = recommended.filter((c) => !c.connection).map((c) => c.id);
  // Chain the OAuth flows: each one returns to the next start URL.
  const connectAllHref = nextUnconnected.reduceRight(
    (ret, id) => `/api/oauth/start/${id}?returnTo=${encodeURIComponent(ret)}`,
    "/onboarding/tools"
  );

  return (
    <div className="space-y-6">
      <Suspense>
        <ReturnToast />
      </Suspense>
      <div className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">Connect your tools</h1>
        <p className="text-muted-foreground">
          Each tool feeds context into the shared hub. You choose what&apos;s shared, and with whom, on the next step.
        </p>
        <div className="flex items-center gap-3 pt-2">
          <Progress value={(connected / all.length) * 100} className="max-w-xs" />
          <span className="text-muted-foreground text-sm">
            {connected} of {all.length} connected
          </span>
        </div>
      </div>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-medium">Recommended for your team</h2>
            <p className="text-muted-foreground text-sm">
              Based on the {template.label} template and what your teammates already use.
            </p>
          </div>
          {nextUnconnected.length > 1 && (
            <Button asChild variant="outline" size="sm">
              <a href={connectAllHref}>Connect all {nextUnconnected.length}</a>
            </Button>
          )}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          {recommended.map((c) => (
            <ConnectorCard key={c.id} c={c} returnTo="/onboarding/tools" hint={hint(c.id)} />
          ))}
        </div>
      </section>

      {others.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-muted-foreground text-sm font-medium">More tools</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            {others.map((c) => (
              <ConnectorCard key={c.id} c={c} returnTo="/onboarding/tools" />
            ))}
          </div>
        </section>
      )}

      <div className="flex justify-between">
        <Button variant="ghost" asChild>
          <Link href="/onboarding/profile">
            <ArrowLeft /> Back
          </Link>
        </Button>
        <Button asChild disabled={connected === 0}>
          <Link href={connected ? "/onboarding/sharing" : "#"} aria-disabled={connected === 0}>
            {connected ? "Continue" : "Connect at least one tool"} <ArrowRight />
          </Link>
        </Button>
      </div>
    </div>
  );
}
