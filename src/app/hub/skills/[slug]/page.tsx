import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Download, Sparkles, ThumbsDown, ThumbsUp } from "lucide-react";
import { requireUser } from "@/lib/session";
import { getSkill, listRuns, listVersions } from "@/lib/skills";
import { TOOLS } from "@/lib/toolbox";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { RelativeTime } from "@/components/hub/relative-time";
import { PublishVersion } from "./publish-version";

export const dynamic = "force-dynamic";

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
    <div className="bg-muted/40 min-h-svh">
      <main className="mx-auto max-w-6xl space-y-6 px-4 py-6">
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
            </h1>
            <p className="text-muted-foreground max-w-2xl">{skill.description}</p>
            <p className="text-muted-foreground text-sm">
              {isManager ? "You own this skill" : `Owned by ${skill.manager_name}`} ·{" "}
              {skill.visibility === "org" ? "Everyone can use it" : `Team ${skill.team}`} · {runs.length} recent runs
            </p>
          </div>
          <Button variant="outline" asChild>
            <a href={`/api/v1/skills/${skill.id}/skill.md`}>
              <Download /> Download SKILL.md
            </a>
          </Button>
        </div>

        <div className="grid gap-6 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
          <div className="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle>Instructions</CardTitle>
                <CardDescription>What runs every time someone&apos;s agent uses this skill</CardDescription>
              </CardHeader>
              <CardContent>
                <pre className="bg-muted max-h-[480px] overflow-auto rounded-md p-4 text-sm leading-relaxed whitespace-pre-wrap" data-testid="instructions">
                  {skill.instructions}
                </pre>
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
                  <ul className="divide-y">
                    {runs.map((r) => (
                      <li key={r.id} className="space-y-1 py-3 text-sm">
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
                        {r.error && <p className="text-destructive">{r.error}</p>}
                        {r.feedback && <p className="text-muted-foreground italic">&ldquo;{r.feedback}&rdquo;</p>}
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          </div>

          <div className="space-y-6">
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
            {isManager && <PublishVersion id={skill.id} current={skill.instructions ?? ""} />}
          </div>
        </div>
      </main>
    </div>
  );
}
