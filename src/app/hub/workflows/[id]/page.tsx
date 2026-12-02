import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Bot, CalendarClock, CircleCheck, CircleX, Clock, Inbox, Loader2, ShieldCheck, Sparkles, Zap } from "lucide-react";
import { requireUser } from "@/lib/session";
import { getWorkflow, listWorkflowRuns, type WorkflowRunView } from "@/lib/workflows";
import { formatBytes } from "@/lib/drive";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { RelativeTime } from "@/components/hub/relative-time";
import { CopyResult, WorkflowActions } from "@/components/hub/workflow-client";
import { Markdown } from "@/components/hub/markdown";
import { FileIcon, FILE_TYPES, fileType } from "@/components/hub/file-icon";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

/** Generated files are shown as cards below the output, so drop their raw URLs from it. */
const withoutFileLinks = (out: string) => out.replace(/^\/api\/v1\/files\/[\w-]+\s*$/gm, "").trim();

const iso = (sqlite: string) => new Date(sqlite.replace(" ", "T") + "Z").toISOString();

type Overall = "done" | "failed" | "working" | "review";
const OVERALL: Record<Overall, { label: string; Icon: typeof CircleCheck; tint: string; variant: "secondary" | "destructive" | "outline" }> = {
  done: { label: "Done", Icon: CircleCheck, tint: "text-emerald-600", variant: "secondary" },
  failed: { label: "Failed", Icon: CircleX, tint: "text-destructive", variant: "destructive" },
  working: { label: "Running", Icon: Clock, tint: "text-muted-foreground", variant: "outline" },
  review: { label: "In review", Icon: ShieldCheck, tint: "text-amber-600", variant: "outline" },
};

function overall(r: WorkflowRunView): Overall {
  const skills = r.steps.filter((s) => s.kind === "skill");
  if (skills.some((s) => s.status === "failed")) return "failed";
  if (skills.some((s) => s.status === "queued" || s.status === "running")) return "working";
  if (skills.some((s) => s.review_status === "pending" || s.review_status === "changes_requested")) return "review";
  return "done";
}

/** First meaningful line of a result, for the run list. */
function preview(r: WorkflowRunView) {
  for (const s of r.steps) {
    if (s.kind === "agent") return `Sent to your agent: ${s.title}`;
    const line = withoutFileLinks(s.output ?? "")
      .split("\n")
      .filter((l) => !l.startsWith("#"))
      .map((l) => l.replace(/^[#>*\-\d.\s]+/, "").replace(/[*_`]/g, "").trim())
      .find(Boolean);
    if (line) return line;
    if (s.files.length) return s.files.map((f) => f.name).join(", ");
  }
  return "";
}

export default async function WorkflowPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ run?: string }> }) {
  const user = await requireUser();
  const w = getWorkflow(user, (await params).id);
  if (!w) notFound();
  const runs = listWorkflowRuns(user, w.id);
  const mine = w.owner_id === user.id;
  const picked = (await searchParams).run;
  const sel = runs.find((r) => r.id === picked) ?? runs[0];
  const counts = runs.reduce((a, r) => ((a[overall(r)] += 1), a), { done: 0, failed: 0, working: 0, review: 0 } as Record<Overall, number>);
  const fileCount = runs.reduce((n, r) => n + r.steps.reduce((m, s) => m + (s.kind === "skill" ? s.files.length : 0), 0), 0);

  return (
    <main className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6 sm:py-10">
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

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4" data-testid="run-stats">
        {[
          ["Runs", runs.length],
          ["Succeeded", counts.done],
          ["Need attention", counts.failed + counts.review],
          ["Files made", fileCount],
        ].map(([label, n]) => (
          <Card key={label} className="gap-1 py-4">
            <CardContent className="px-4">
              <div className="text-2xl font-semibold tabular-nums">{n}</div>
              <div className="text-muted-foreground text-xs">{label}</div>
            </CardContent>
          </Card>
        ))}
      </div>

      {runs.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-2 py-12 text-center">
            <Inbox className="text-muted-foreground size-6" />
            <p className="font-medium">No results yet</p>
            <p className="text-muted-foreground max-w-sm text-sm">Use Run now to try it. Results show here, land in your Memory inbox, and generated files go to Drive.</p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[320px_minmax(0,1fr)]">
          <Card className="gap-0 self-start py-0 lg:sticky lg:top-4">
            <CardHeader className="border-b py-4">
              <CardTitle className="text-sm">Results</CardTitle>
              <CardDescription className="text-xs">Newest first</CardDescription>
            </CardHeader>
            <ol className="max-h-[60vh] divide-y overflow-auto" data-testid="workflow-runs">
              {runs.map((r) => {
                const o = OVERALL[overall(r)];
                return (
                  <li key={r.id}>
                    <Link
                      href={`/hub/workflows/${w.id}?run=${r.id}`}
                      scroll={false}
                      aria-current={r.id === sel.id}
                      className={cn("hover:bg-accent/60 flex gap-3 px-4 py-3", r.id === sel.id && "bg-accent")}
                      data-testid="workflow-run"
                    >
                      <o.Icon className={cn("mt-0.5 size-4 shrink-0", o.tint)} aria-label={o.label} />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2 text-sm">
                          <span className="truncate font-medium">{r.cause}</span>
                          <span className="text-muted-foreground ml-auto shrink-0 text-xs">
                            <RelativeTime iso={iso(r.created_at)} />
                          </span>
                        </span>
                        <span className="text-muted-foreground line-clamp-2 text-xs">{preview(r) || o.label}</span>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ol>
          </Card>

          <RunReader run={sel} mine={mine} owner={w.owner_name ?? "the owner"} />
        </div>
      )}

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
    </main>
  );
}

function RunReader({ run, mine, owner }: { run: WorkflowRunView; mine: boolean; owner: string }) {
  const o = OVERALL[overall(run)];
  return (
    <Card className="gap-0 py-0" data-testid="run-reader">
      <CardHeader className="flex flex-row flex-wrap items-center gap-2 border-b py-4">
        <CardTitle className="text-base">{run.cause}</CardTitle>
        <Badge variant={o.variant}>
          <o.Icon /> {o.label}
        </Badge>
        <span className="text-muted-foreground text-sm">
          <RelativeTime iso={iso(run.created_at)} />
        </span>
      </CardHeader>
      <CardContent className="divide-y px-0">
        {!mine && <p className="text-muted-foreground px-6 py-4 text-sm">Results go to {owner}.</p>}
        {run.steps.map((s) =>
          s.kind === "skill" ? (
            <section key={s.run_id} className="space-y-4 px-6 py-5">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <Sparkles className="size-4" />
                {s.skill_slug ? (
                  <Link href={`/hub/skills/${s.skill_slug}`} className="font-medium underline-offset-2 hover:underline">
                    {s.skill_name}
                  </Link>
                ) : (
                  <span className="font-medium">{s.skill_name}</span>
                )}
                {s.review_status === "pending" && (
                  <Badge variant="outline">
                    <ShieldCheck /> Waiting for review
                  </Badge>
                )}
                {s.review_status === "changes_requested" && <Badge variant="outline">Sent back for changes</Badge>}
                {s.output && withoutFileLinks(s.output) && (
                  <span className="ml-auto">
                    <CopyResult text={withoutFileLinks(s.output)} />
                  </span>
                )}
              </div>
              {(s.status === "queued" || s.status === "running") && (
                <div className="text-muted-foreground flex items-center gap-2 rounded-lg border border-dashed p-4 text-sm">
                  <Loader2 className="size-4 animate-spin" /> Waiting for the skill to pick it up. The result shows here when it&apos;s done.
                </div>
              )}
              {s.error && (
                <div className="border-destructive/30 bg-destructive/5 text-destructive rounded-lg border p-4 text-sm">
                  <div className="font-medium">The skill couldn&apos;t finish</div>
                  <p>{s.error}</p>
                </div>
              )}
              {s.output && withoutFileLinks(s.output) && (
                <article className="bg-background rounded-lg border p-5" data-testid="workflow-output">
                  <Markdown text={withoutFileLinks(s.output)} />
                </article>
              )}
              {s.files.length > 0 && (
                <div className="grid gap-2 sm:grid-cols-2">
                  {s.files.map((f) => (
                    <Link
                      key={f.id}
                      href={`/hub/drive/${f.id}`}
                      className="hover:bg-accent/60 flex items-center gap-3 rounded-lg border p-3 text-sm"
                      data-testid="workflow-file"
                    >
                      <FileIcon name={f.name} mime={f.mime} tile />
                      <span className="min-w-0">
                        <span className="block truncate font-medium">{f.name}</span>
                        <span className="text-muted-foreground text-xs">
                          {FILE_TYPES[fileType(f.name, f.mime)].label} · {formatBytes(f.size)} · saved to Drive
                        </span>
                      </span>
                    </Link>
                  ))}
                </div>
              )}
              {s.status === "succeeded" && !s.output && !s.files.length && !s.review_status && (
                <p className="text-muted-foreground text-sm">Finished with no output.</p>
              )}
            </section>
          ) : (
            <section key={s.entry_id} className="flex items-center gap-3 px-6 py-4 text-sm">
              <Bot className="size-4 shrink-0" />
              <span className="min-w-0 flex-1 truncate">Sent to your agent&apos;s inbox: {s.title}</span>
              {s.object_id && (
                <Button variant="outline" size="sm" asChild>
                  <Link href={`/hub/memory/${s.object_id}`}>Open task</Link>
                </Button>
              )}
            </section>
          )
        )}
      </CardContent>
    </Card>
  );
}
