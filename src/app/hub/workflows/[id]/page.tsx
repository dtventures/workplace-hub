import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Bot, CalendarClock, FileText, ShieldCheck, Sparkles, Zap } from "lucide-react";
import { requireUser } from "@/lib/session";
import { getWorkflow, listWorkflowRuns } from "@/lib/workflows";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { RelativeTime } from "@/components/hub/relative-time";
import { WorkflowActions } from "@/components/hub/workflow-client";

export const dynamic = "force-dynamic";

/** Generated files are listed as links below the output, so drop their raw URLs from it. */
const withoutFileLinks = (out: string) => out.replace(/^\/api\/v1\/files\/[\w-]+\s*$/gm, "").trim();

const STATUS: Record<string, { label: string; variant: "default" | "secondary" | "destructive" | "outline" }> = {
  queued: { label: "Queued", variant: "outline" },
  running: { label: "Running", variant: "outline" },
  succeeded: { label: "Done", variant: "secondary" },
  failed: { label: "Failed", variant: "destructive" },
};

const iso = (sqlite: string) => new Date(sqlite.replace(" ", "T") + "Z").toISOString();

export default async function WorkflowPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const w = getWorkflow(user, (await params).id);
  if (!w) notFound();
  const runs = listWorkflowRuns(user, w.id);
  const mine = w.owner_id === user.id;

  return (
    <main className="mx-auto max-w-5xl space-y-8 px-4 py-8 sm:px-6 sm:py-10">
      <Button variant="ghost" size="sm" asChild>
        <Link href="/hub?tab=workflows">
          <ArrowLeft /> Workflows
        </Link>
      </Button>

      <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div className="space-y-2">
          <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
            {w.trigger_type === "schedule" ? <CalendarClock className="size-5" /> : <Zap className="size-5" />} {w.name}
            {w.status === "paused" && <Badge variant="outline">Paused</Badge>}
          </h1>
          <p className="text-muted-foreground text-sm">
            {w.trigger_label}
            {w.next_run_at && w.status === "active" && (
              <>
                {" "}
                · next run <RelativeTime iso={w.next_run_at} />
              </>
            )}{" "}
            · {mine ? "Yours" : `Shared by ${w.owner_name}`}
          </p>
        </div>
        {mine && <WorkflowActions id={w.id} status={w.status} />}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Steps</CardTitle>
          <CardDescription>What happens on every run</CardDescription>
        </CardHeader>
        <CardContent>
          <ol className="space-y-3 text-sm">
            {w.steps.map((s, i) => (
              <li key={i} className="flex gap-3">
                <span className="bg-muted flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-medium">{i + 1}</span>
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-1.5 font-medium">
                    {s.skillId ? <Sparkles className="size-3.5" /> : <Bot className="size-3.5" />} {w.skill_names?.[i]}
                  </div>
                  <p className="text-muted-foreground">{s.prompt}</p>
                </div>
              </li>
            ))}
          </ol>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Results</CardTitle>
          <CardDescription>
            Every run, newest first. Results also land in your Memory inbox and generated files in Drive, so your agent can pick them up.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {runs.length === 0 ? (
            <p className="text-muted-foreground text-sm">No runs yet. Use Run now to try it.</p>
          ) : (
            <ol className="divide-y" data-testid="workflow-runs">
              {runs.map((r) => (
                <li key={r.id} className="space-y-3 py-4" data-testid="workflow-run">
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="font-medium">{r.cause}</span>
                    <span className="text-muted-foreground">
                      · <RelativeTime iso={iso(r.created_at)} />
                    </span>
                  </div>
                  {r.steps.map((s) =>
                    s.kind === "skill" ? (
                      <div key={s.run_id} className="bg-muted/40 space-y-2 rounded-lg border p-3 text-sm">
                        <div className="flex flex-wrap items-center gap-2">
                          <Sparkles className="size-3.5" />
                          {s.skill_slug ? (
                            <Link href={`/hub/skills/${s.skill_slug}`} className="font-medium underline-offset-2 hover:underline">
                              {s.skill_name}
                            </Link>
                          ) : (
                            <span className="font-medium">{s.skill_name}</span>
                          )}
                          <Badge variant={STATUS[s.status].variant}>{STATUS[s.status].label}</Badge>
                          {s.review_status === "pending" && (
                            <Badge variant="outline">
                              <ShieldCheck /> Waiting for review
                            </Badge>
                          )}
                          {s.review_status === "changes_requested" && <Badge variant="outline">Sent back for changes</Badge>}
                        </div>
                        {s.output && withoutFileLinks(s.output) && (
                          <pre className="bg-background max-h-64 overflow-auto rounded-md p-3 text-xs whitespace-pre-wrap" data-testid="workflow-output">
                            {withoutFileLinks(s.output)}
                          </pre>
                        )}
                        {s.error && <p className="text-destructive">{s.error}</p>}
                        {(s.status === "queued" || s.status === "running") && (
                          <p className="text-muted-foreground text-xs">Waiting for the skill to pick it up. The result shows here when it&apos;s done.</p>
                        )}
                        {s.files.length > 0 && (
                          <div className="flex flex-wrap gap-3">
                            {s.files.map((f) => (
                              <a key={f.id} href={`/hub/drive/${f.id}`} className="inline-flex items-center gap-1 text-xs underline underline-offset-2" data-testid="workflow-file">
                                <FileText className="size-3.5" /> {f.name}
                              </a>
                            ))}
                            <Link href="/hub?tab=drive" className="text-muted-foreground text-xs">
                              Open Drive
                            </Link>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div key={s.entry_id} className="bg-muted/40 flex items-center gap-2 rounded-lg border p-3 text-sm">
                        <Bot className="size-3.5 shrink-0" />
                        <span className="min-w-0 flex-1 truncate">Sent to your agent&apos;s inbox: {s.title}</span>
                        {s.object_id && (
                          <Link href={`/hub/memory/${s.object_id}`} className="text-xs underline underline-offset-2">
                            Open task
                          </Link>
                        )}
                      </div>
                    )
                  )}
                  {!mine && <p className="text-muted-foreground text-xs">Results go to {w.owner_name}.</p>}
                </li>
              ))}
            </ol>
          )}
        </CardContent>
      </Card>
    </main>
  );
}
