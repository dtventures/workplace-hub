"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ChevronRight, Loader2, PenLine, Sparkles, ThumbsDown, ThumbsUp, Upload } from "lucide-react";
import { toast } from "sonner";
import { createSkillAction } from "@/app/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { Skill } from "@/lib/skills";
import { SkillUpload } from "./skill-upload";

export function SkillsPanel({ skills, viewerId }: { skills: Skill[]; viewerId: string }) {
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
      <div className="space-y-4">
        <div>
          <h2 className="text-lg font-semibold">Skills</h2>
          <p className="text-muted-foreground text-sm">
            Shared skills for repeatable work. They run centrally, so when someone improves one, everyone&apos;s agent
            gets the better version. Click a skill to see its instructions, versions and runs.
          </p>
        </div>
        {skills.length === 0 && (
          <Card className="border-dashed">
            <CardContent className="text-muted-foreground py-6 text-center text-sm">
              No skills yet. Upload a SKILL.md, or let an agent offer to save one after it does a task.
            </CardContent>
          </Card>
        )}
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          {skills.map((f) => {
            const s = f.stats!;
            const rate = s.succeeded + s.failed ? Math.round((s.succeeded / (s.succeeded + s.failed)) * 100) : null;
            return (
              <Link key={f.id} href={`/hub/skills/${f.slug}`} className="group rounded-xl outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50" data-testid="skill">
                <Card className="group-hover:border-foreground/20 h-full gap-3 transition-colors">
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2">
                      <Sparkles className="size-4" /> {f.name}
                    </CardTitle>
                    <CardDescription className="line-clamp-2">{f.description}</CardDescription>
                    <CardAction>
                      <Badge variant="outline">v{f.current_version}</Badge>
                    </CardAction>
                  </CardHeader>
                  <CardContent className="text-muted-foreground flex flex-wrap gap-x-3 gap-y-1 text-xs">
                    <span>{s.runs} runs</span>
                    {s.queued > 0 && <span>{s.queued} queued</span>}
                    {rate !== null && <span>{rate}% succeeded</span>}
                    <span className="flex items-center gap-1">
                      <ThumbsUp className="size-3" /> {s.up}
                    </span>
                    <span className="flex items-center gap-1">
                      <ThumbsDown className="size-3" /> {s.down}
                    </span>
                  </CardContent>
                  <CardFooter className="text-muted-foreground mt-auto justify-between text-xs">
                    <span>
                      {f.manager_id === viewerId ? "Yours" : `By ${f.manager_name}`} · {f.visibility === "org" ? "Everyone" : "Team"}
                    </span>
                    <ChevronRight className="size-4 transition-transform group-hover:translate-x-0.5" />
                  </CardFooter>
                </Card>
              </Link>
            );
          })}
        </div>
      </div>
      <div className="space-y-4">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Upload className="size-4" /> Upload a skill
            </CardTitle>
            <CardDescription>Bring a SKILL.md from Claude Code or anywhere else. Uploading one you own again ships a new version.</CardDescription>
          </CardHeader>
          <CardContent>
            <SkillUpload />
          </CardContent>
        </Card>
        <WriteSkill />
      </div>
    </div>
  );
}

function WriteSkill() {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(createSkillAction, undefined);
  const [visibility, setVisibility] = useState("team");
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state?.ok) {
      toast.success(state.ok);
      formRef.current?.reset();
      setOpen(false);
    }
  }, [state]);

  if (!open)
    return (
      <Button variant="ghost" className="w-full" onClick={() => setOpen(true)}>
        <PenLine /> Or write one by hand
      </Button>
    );
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <PenLine className="size-4" /> Write a skill
        </CardTitle>
      </CardHeader>
      <CardContent>
        <form ref={formRef} action={action} className="grid gap-4">
          <input type="hidden" name="visibility" value={visibility} />
          <div className="grid gap-2">
            <Label htmlFor="f-name">Name</Label>
            <Input id="f-name" name="name" placeholder="Slide decks" required />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="f-desc">What it does</Label>
            <Input id="f-desc" name="description" placeholder="Turns an outline into an on-brand deck" required />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="f-instr">Instructions</Label>
            <Textarea id="f-instr" name="instructions" rows={5} placeholder="Steps, templates and the quality bar to follow" required />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="f-trig">Requests it should handle (one per line)</Label>
            <Textarea id="f-trig" name="triggers" rows={3} placeholder={"make a slide deck\ncreate a presentation for"} />
          </div>
          <div className="flex items-center justify-between gap-3">
            <Label>Who can use it</Label>
            <ToggleGroup type="single" variant="outline" size="sm" value={visibility} onValueChange={(v) => v && setVisibility(v)}>
              <ToggleGroupItem value="team">My team</ToggleGroupItem>
              <ToggleGroupItem value="org">Everyone</ToggleGroupItem>
            </ToggleGroup>
          </div>
          {state?.error && <p className="text-destructive text-sm">{state.error}</p>}
          <div className="flex gap-2">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending} className="flex-1">
              {pending && <Loader2 className="animate-spin" />}
              Create skill
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
