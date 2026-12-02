import Link from "next/link";
import { ArrowRight, CalendarClock, Sparkles, Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { User } from "@/lib/repo";
import { listWorkflows } from "@/lib/workflows";
import { suggestWorkflows } from "@/lib/suggestions";
import { listSkills } from "@/lib/skills";
import { EVENTS } from "@/lib/events-catalog";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { NewWorkflow, SuggestionActions, WorkflowActions } from "./workflow-client";
import { RelativeTime } from "./relative-time";

export function WorkflowsPanel({ user }: { user: User }) {
  const suggestions = suggestWorkflows(user);
  const all = listWorkflows(user);
  const mine = all.filter((w) => w.owner_id === user.id);
  const team = all.filter((w) => w.owner_id !== user.id);
  const skills = listSkills(user).map((s) => ({ id: s.id, name: s.name }));

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
      <div className="space-y-8">
        <div>
          <h2 className="text-lg font-semibold">Workflows</h2>
          <p className="text-muted-foreground text-sm">
            Repeated work that runs itself: on a schedule, or when something happens in your tools. Each run uses a shared
            skill or hands the task to your agent.
          </p>
        </div>

        {suggestions.length > 0 && (
          <section className="space-y-3" aria-label="Suggested workflows">
            <h3 className="flex items-center gap-2 text-sm font-medium">
              <Sparkles className="size-4" /> Suggested for you
            </h3>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {suggestions.map((s) => (
                <Card key={s.key} className="gap-3 border-dashed py-5" data-testid="suggestion">
                  <CardHeader className="px-5">
                    <Badge variant="secondary" className="mb-1">
                      {s.reason}
                    </Badge>
                    <CardTitle className="text-sm">{s.name}</CardTitle>
                    <CardDescription className="text-xs">{s.description}</CardDescription>
                  </CardHeader>
                  <CardContent className="text-muted-foreground space-y-1 px-5 text-xs">
                    <div className="flex items-center gap-1.5">
                      {s.input.trigger.type === "schedule" ? <CalendarClock className="size-3.5" /> : <Zap className="size-3.5" />}
                      {s.triggerLabel}
                    </div>
                    <div>{s.stepLabel}</div>
                  </CardContent>
                  <div className="px-5">
                    <SuggestionActions suggestionKey={s.key} />
                  </div>
                </Card>
              ))}
            </div>
          </section>
        )}

        <section className="space-y-3">
          <h3 className="text-sm font-medium">Yours</h3>
          {mine.length === 0 && <p className="text-muted-foreground text-sm">None yet. Turn on a suggestion or create one.</p>}
          <div className="space-y-3">
            {mine.map((w) => (
              <Card key={w.id} className="gap-3 py-5" data-testid="workflow">
                <CardHeader className="px-5">
                  <CardTitle className="flex items-center gap-2 text-sm">
                    {w.trigger_type === "schedule" ? <CalendarClock className="size-4" /> : <Zap className="size-4" />}
                    <Link href={`/hub/workflows/${w.id}`} className="hover:underline underline-offset-2" data-testid="workflow-link">
                      {w.name}
                    </Link>
                    {w.status === "paused" && <Badge variant="outline">Paused</Badge>}
                  </CardTitle>
                  <CardDescription className="text-xs">{w.trigger_label}</CardDescription>
                </CardHeader>
                <CardContent className="text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-1 px-5 text-xs">
                  <span>{w.skill_names?.join(", ")}</span>
                  <span>· {w.runs ?? 0} runs</span>
                  {w.last_run_at && (
                    <span>
                      · last <RelativeTime iso={new Date(w.last_run_at.replace(" ", "T") + "Z").toISOString()} />
                    </span>
                  )}
                  {w.next_run_at && w.status === "active" && (
                    <span>
                      · next <RelativeTime iso={w.next_run_at} />
                    </span>
                  )}
                  {w.origin.startsWith("team:") && <Badge variant="outline" className="text-[10px]">From your team setup</Badge>}
                </CardContent>
                <div className="flex flex-wrap items-center gap-2 px-5">
                  <WorkflowActions id={w.id} status={w.status} />
                  <Button size="sm" variant="link" asChild className="px-1">
                    <Link href={`/hub/workflows/${w.id}`}>
                      Results <ArrowRight />
                    </Link>
                  </Button>
                </div>
              </Card>
            ))}
          </div>
        </section>

        {team.length > 0 && (
          <section className="space-y-3">
            <h3 className="text-sm font-medium">Shared by your team</h3>
            {team.map((w) => (
              <div key={w.id} className="bg-card flex items-center gap-3 rounded-lg border px-4 py-3 text-sm">
                {w.trigger_type === "schedule" ? <CalendarClock className="size-4" /> : <Zap className="size-4" />}
                <div className="min-w-0 flex-1">
                  <Link href={`/hub/workflows/${w.id}`} className="font-medium hover:underline">
                    {w.name}
                  </Link>
                  <div className="text-muted-foreground text-xs">
                    {w.trigger_label} · {w.owner_name}
                  </div>
                </div>
              </div>
            ))}
          </section>
        )}
      </div>

      <NewWorkflow skills={skills} events={EVENTS.map((e) => ({ id: e.id, label: e.label }))} />
    </div>
  );
}
