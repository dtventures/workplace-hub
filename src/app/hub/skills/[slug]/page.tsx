import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Download, PenLine, ShieldCheck, Sparkles, ThumbsDown, ThumbsUp } from "lucide-react";
import { requireUser } from "@/lib/session";
import { getSkill, listRuns, listVersions } from "@/lib/skills";
import { TOOLS } from "@/lib/toolbox";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { RelativeTime } from "@/components/hub/relative-time";
import { Markdown } from "@/components/hub/markdown";
import { FileIcon } from "@/components/hub/file-icon";
import { ReviewToggle, RunReview } from "@/components/hub/review-client";
import { filesForRun } from "@/lib/drive";

export const dynamic = "force-dynamic";

/** Generated files are listed as links below the output, so drop their raw URLs from it. */
const withoutFileLinks = (out: string) => out.replace(/^\/api\/v1\/files\/[\w-]+\s*$/gm, "").trim();

const REVIEW: Record<string, string> = { pending: "Waiting for review", approved: "Approved", changes_requested: "Sent back" };

const STATUS: Record<string, "default" | "secondary" | "destructive" | "outline"> = {
  succeeded: "secondary",
  failed: "destructive",
  queued: "outline",
  running: "outline",
};

export default async function SkillPage({ params }: { params: Promise<{ slug: string }> }) {
  const user = await requireUser();
  const skill = getSkill(user, (await params).slug);
  if (!skill) notFound();
  const versions = listVersions(user, skill.id);
  const runs = listRuns(user, skill.id);
  const isManager = skill.manager_id === user.id;

  return (
    <div className="bg-background min-h-svh">
      <main className="mx-auto max-w-6xl space-y-8 px-4 py-8 sm:px-6 sm:py-10">
        <Button variant="ghost" size="sm" asChild>
          <Link href="/hub?tab=skills">
            <ArrowLeft /> All skills
          </Link>
        </Button>

        <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
          <div className="space-y-2">
            <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
              <Sparkles className="size-5" /> {skill.name}
              <Badge variant="outline">v{skill.current_version}</Badge>
              {skill.status !== "active" && <Badge variant="secondary">{skill.status === "paused" ? "Paused" : "Draft"}</Badge>}
            </h1>
            <p className="text-muted-foreground max-w-2xl">{skill.description}</p>
            <p className="text-muted-foreground text-sm">
              {isManager ? "You own this skill" : `Owned by ${skill.manager_name}`} ·{" "}
              {skill.visibility === "org" ? "Everyone can use it" : `Team ${skill.team}`} · {runs.length} recent runs
              {skill.review_required && (
                <>
                  {" "}
                  · <ShieldCheck className="inline size-3.5" /> Results are reviewed
                </>
              )}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {isManager && (
              <Button asChild data-testid="edit-skill">
                <Link href={`/hub/skills/${skill.slug}/edit`}>
                  <PenLine /> Edit skill
                </Link>
              </Button>
            )}
            <Button variant="outline" asChild>
              <a href={`/api/v1/skills/${skill.id}/skill.md`}>
                <Download /> Download SKILL.md
              </a>
            </Button>
          </div>
        </div>

        <div className="grid gap-6 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
          <div className="space-y-8">
            <Card>
              <CardHeader>
                <CardTitle>Instructions</CardTitle>
                <CardDescription>What runs every time someone&apos;s agent uses this skill</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="max-h-[480px] overflow-auto" data-testid="instructions">
                  <Markdown text={skill.instructions ?? ""} />
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Recent runs</CardTitle>
                <CardDescription>Every request, its result and how the requester rated it</CardDescription>
              </CardHeader>
              <CardContent>
                {runs.length === 0 ? (
                  <p className="text-muted-foreground text-sm">No runs yet.</p>
                ) : (
                  <ul className="divide-y" data-testid="runs">
                    {runs.map((r) => (
                      <li key={r.id} className="space-y-1 py-3 text-sm" data-testid="run">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant={STATUS[r.status]}>{r.status}</Badge>
                          <span className="font-medium">{r.requester_name}</span>
                          {r.via && <span className="text-muted-foreground">via {r.via}</span>}
                          <span className="text-muted-foreground">· v{r.version} ·</span>
                          <span className="text-muted-foreground">
                            <RelativeTime iso={new Date(r.created_at + "Z").toISOString()} />
                          </span>
                          {r.rating === 1 && <ThumbsUp className="size-3.5 text-emerald-600" />}
                          {r.rating === -1 && <ThumbsDown className="text-destructive size-3.5" />}
                        </div>
                        <p className="text-muted-foreground line-clamp-2">{r.input}</p>
                        {r.review_status && (
                          <Badge variant={r.review_status === "approved" ? "secondary" : "outline"}>
                            <ShieldCheck /> {REVIEW[r.review_status]}
                          </Badge>
                        )}
                        {r.review_status === "changes_requested" && r.review_note && (
                          <p className="text-muted-foreground text-xs">Note: {r.review_note}</p>
                        )}
                        {r.output && withoutFileLinks(r.output) ? (
                          <div className="bg-muted/40 mt-1 max-h-64 overflow-auto rounded-lg border p-3" data-testid="run-output">
                            <Markdown text={withoutFileLinks(r.output)} compact />
                          </div>
                        ) : (
                          r.review_status === "pending" && <p className="text-muted-foreground text-xs">The result is with the skill&apos;s owner for review.</p>
                        )}
                        {(isManager || r.requester_id === user.id) &&
                          (r.review_status !== "pending" || isManager) &&
                          filesForRun(r.id)
                            .filter((f) => f.owner_id === user.id || isManager)
                            .map((f) => (
                              <a key={f.id} href={`/hub/drive/${f.id}`} className="mr-3 inline-flex items-center gap-1 text-xs underline underline-offset-2">
                                <FileIcon name={f.name} mime={f.mime} className="size-3.5" /> {f.name}
                              </a>
                            ))}
                        {isManager && r.review_status === "pending" && <RunReview runId={r.id} />}
                        {r.error && <p className="text-destructive">{r.error}</p>}
                        {r.feedback && <p className="text-muted-foreground italic">&ldquo;{r.feedback}&rdquo;</p>}
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          </div>

          <div className="space-y-8">
            <Card>
              <CardHeader>
                <CardTitle>Handles requests like</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-wrap gap-2">
                {skill.triggers.map((t) => (
                  <Badge key={t} variant="secondary">
                    {t}
                  </Badge>
                ))}
              </CardContent>
            </Card>
            <Card data-testid="skill-tools">
              <CardHeader>
                <CardTitle>Tools it can use</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-wrap gap-2">
                {skill.tools.length === 0 ? (
                  <p className="text-muted-foreground text-sm">None. It works only from the request and hub context.</p>
                ) : (
                  skill.tools.map((n) => (
                    <Badge key={n} variant="outline" title={n}>
                      {TOOLS.find((t) => t.name === n)?.title ?? n}
                    </Badge>
                  ))
                )}
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>Versions</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {versions.map((v, i) => (
                  <div key={v.version} className="space-y-1">
                    {i > 0 && <Separator className="mb-3" />}
                    <div className="flex items-center gap-2 text-sm">
                      <Badge variant={v.version === skill.current_version ? "default" : "outline"}>v{v.version}</Badge>
                      <span className="text-muted-foreground">{v.author_name}</span>
                    </div>
                    <p className="text-sm">{v.changelog}</p>
                  </div>
                ))}
              </CardContent>
            </Card>
            {isManager && (
              <Card data-testid="review-settings">
                <CardHeader>
                  <CardTitle>Human review</CardTitle>
                </CardHeader>
                <CardContent>
                  <ReviewToggle skillId={skill.id} on={skill.review_required} />
                </CardContent>
              </Card>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
