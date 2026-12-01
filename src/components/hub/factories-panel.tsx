"use client";

import { useActionState, useEffect, useRef } from "react";
import { Factory as FactoryIcon, Loader2, Plus, ThumbsDown, ThumbsUp } from "lucide-react";
import { toast } from "sonner";
import { createFactoryAction } from "@/app/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { Factory } from "@/lib/factories";
import { useState } from "react";

export function FactoriesPanel({ factories, viewerId }: { factories: Factory[]; viewerId: string }) {
  const [state, action, pending] = useActionState(createFactoryAction, undefined);
  const [visibility, setVisibility] = useState("team");
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state?.ok) {
      toast.success(state.ok);
      formRef.current?.reset();
    }
  }, [state]);

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
      <div className="space-y-4">
        <div>
          <h2 className="text-lg font-semibold">Factories</h2>
          <p className="text-muted-foreground text-sm">
            Shared agents for repeatable work. Anyone&apos;s personal agent can send them a task; the manager sees every run
            and ships improvements for everyone at once.
          </p>
        </div>
        {factories.length === 0 && (
          <Card className="border-dashed">
            <CardContent className="text-muted-foreground py-6 text-center text-sm">
              No factories yet. When someone&apos;s agent does a task twice, it should offer to make one.
            </CardContent>
          </Card>
        )}
        <div className="grid gap-4 md:grid-cols-2">
          {factories.map((f) => {
            const s = f.stats!;
            const rate = s.succeeded + s.failed ? Math.round((s.succeeded / (s.succeeded + s.failed)) * 100) : null;
            return (
              <Card key={f.id} className="gap-3" data-testid="factory">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <FactoryIcon className="size-4" /> {f.name}
                  </CardTitle>
                  <CardDescription>{f.description}</CardDescription>
                  <CardAction>
                    <Badge variant="outline">v{f.current_version}</Badge>
                  </CardAction>
                </CardHeader>
                <CardContent className="text-muted-foreground space-y-2 text-xs">
                  <div className="flex flex-wrap gap-x-3 gap-y-1">
                    <span>{s.runs} runs</span>
                    {s.queued > 0 && <span>{s.queued} queued</span>}
                    {rate !== null && <span>{rate}% succeeded</span>}
                    <span className="flex items-center gap-1">
                      <ThumbsUp className="size-3" /> {s.up}
                    </span>
                    <span className="flex items-center gap-1">
                      <ThumbsDown className="size-3" /> {s.down}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {f.triggers.slice(0, 3).map((t) => (
                      <Badge key={t} variant="secondary" className="max-w-full truncate text-[10px]">
                        {t}
                      </Badge>
                    ))}
                  </div>
                </CardContent>
                <CardFooter className="text-muted-foreground text-xs">
                  Managed by {f.manager_id === viewerId ? "you" : f.manager_name} · {f.visibility === "org" ? "Company-wide" : `Team ${f.team}`}
                </CardFooter>
              </Card>
            );
          })}
        </div>
      </div>
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Plus className="size-4" /> New factory
          </CardTitle>
          <CardDescription>Agents usually create these through the API. You can also set one up by hand.</CardDescription>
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
              <Textarea id="f-instr" name="instructions" rows={5} placeholder="Steps, templates, and quality bar the factory agent follows" required />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="f-trig">Requests it should handle (one per line)</Label>
              <Textarea id="f-trig" name="triggers" rows={3} placeholder={"make a slide deck\ncreate a presentation for"} />
            </div>
            <div className="grid gap-2">
              <Label>Who can use it</Label>
              <ToggleGroup type="single" variant="outline" size="sm" value={visibility} onValueChange={(v) => v && setVisibility(v)}>
                <ToggleGroupItem value="team">My team</ToggleGroupItem>
                <ToggleGroupItem value="org">Everyone</ToggleGroupItem>
              </ToggleGroup>
            </div>
            {state?.error && <p className="text-destructive text-sm">{state.error}</p>}
            <Button type="submit" disabled={pending}>
              {pending && <Loader2 className="animate-spin" />}
              Create factory
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
